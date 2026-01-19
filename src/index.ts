#!/usr/bin/env node

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ListPromptsRequestSchema,
  GetPromptRequestSchema,
  Tool,
  Prompt,
} from "@modelcontextprotocol/sdk/types.js";
import * as fs from "fs";
import * as path from "path";
import { glob } from "glob";

// ============================================================================
// Types
// ============================================================================

interface ProjectContext {
  projectPath: string;
  currentState: string;
  targetState: string;
  analysis: ProjectAnalysis;
  createdAt: string;
}

interface ProjectAnalysis {
  models: ModelInfo[];
  migrations: MigrationInfo[];
  controllers: ControllerInfo[];
  routes: RouteInfo[];
  vuePages: string[];
  vueComponents: string[];
}

interface ModelInfo {
  name: string;
  path: string;
  relations: string[];
}

interface MigrationInfo {
  name: string;
  path: string;
  table: string;
}

interface ControllerInfo {
  name: string;
  path: string;
  methods: string[];
}

interface RouteInfo {
  method: string;
  uri: string;
  controller: string;
  action: string;
}

interface Ticket {
  title: string;
  description: string;
  estimate: "4h" | "8h";
  labels: ("Backend" | "Frontend" | "Testing" | "Database")[];
  checklist: string[];
  context: string[];
}

interface TicketsDraft {
  projectPath: string;
  targetState: string;
  tickets: Ticket[];
  createdAt: string;
}

// ============================================================================
// State Management
// ============================================================================

let currentProjectContext: ProjectContext | null = null;
let currentTicketsDraft: TicketsDraft | null = null;

// ============================================================================
// Project Analysis Functions
// ============================================================================

async function analyzeProject(projectPath: string): Promise<ProjectAnalysis> {
  const srcPath = path.join(projectPath, "src");
  const basePath = fs.existsSync(srcPath) ? srcPath : projectPath;

  return {
    models: await findModels(basePath),
    migrations: await findMigrations(basePath),
    controllers: await findControllers(basePath),
    routes: await parseRoutes(basePath),
    vuePages: await findVueFiles(basePath, "pages"),
    vueComponents: await findVueFiles(basePath, "components"),
  };
}

async function findModels(basePath: string): Promise<ModelInfo[]> {
  const modelsPath = path.join(basePath, "app", "Models");
  if (!fs.existsSync(modelsPath)) return [];

  const files = await glob("*.php", { cwd: modelsPath });
  return files.map((file) => {
    const content = fs.readFileSync(path.join(modelsPath, file), "utf-8");
    const relations = extractRelations(content);
    return {
      name: file.replace(".php", ""),
      path: `app/Models/${file}`,
      relations,
    };
  });
}

function extractRelations(content: string): string[] {
  const relationPatterns = [
    /function\s+(\w+)\(\).*?(?:hasMany|hasOne|belongsTo|belongsToMany)/gs,
  ];
  const relations: string[] = [];

  for (const pattern of relationPatterns) {
    const matches = content.matchAll(pattern);
    for (const match of matches) {
      relations.push(match[1]);
    }
  }
  return relations;
}

async function findMigrations(basePath: string): Promise<MigrationInfo[]> {
  const migrationsPath = path.join(basePath, "database", "migrations");
  if (!fs.existsSync(migrationsPath)) return [];

  const files = await glob("*.php", { cwd: migrationsPath });
  return files.map((file) => {
    const tableMatch = file.match(/create_(\w+)_table/);
    return {
      name: file,
      path: `database/migrations/${file}`,
      table: tableMatch ? tableMatch[1] : "unknown",
    };
  });
}

async function findControllers(basePath: string): Promise<ControllerInfo[]> {
  const controllersPath = path.join(basePath, "app", "Http", "Controllers");
  if (!fs.existsSync(controllersPath)) return [];

  const files = await glob("**/*.php", { cwd: controllersPath });
  return files.map((file) => {
    const content = fs.readFileSync(path.join(controllersPath, file), "utf-8");
    const methods = extractMethods(content);
    return {
      name: file.replace(".php", ""),
      path: `app/Http/Controllers/${file}`,
      methods,
    };
  });
}

function extractMethods(content: string): string[] {
  const methodPattern = /public\s+function\s+(\w+)\s*\(/g;
  const methods: string[] = [];
  let match;

  while ((match = methodPattern.exec(content)) !== null) {
    if (!["__construct", "__invoke"].includes(match[1])) {
      methods.push(match[1]);
    }
  }
  return methods;
}

async function parseRoutes(basePath: string): Promise<RouteInfo[]> {
  const routesFile = path.join(basePath, "routes", "web.php");
  if (!fs.existsSync(routesFile)) return [];

  const content = fs.readFileSync(routesFile, "utf-8");
  const routes: RouteInfo[] = [];

  const routePattern =
    /Route::(get|post|put|patch|delete)\s*\(\s*['"]([^'"]+)['"]\s*,\s*\[([^\]]+)\]/g;
  let match;

  while ((match = routePattern.exec(content)) !== null) {
    const [, method, uri, handler] = match;
    const controllerMatch = handler.match(/(\w+Controller)::class.*?['"](\w+)['"]/);
    if (controllerMatch) {
      routes.push({
        method: method.toUpperCase(),
        uri,
        controller: controllerMatch[1],
        action: controllerMatch[2],
      });
    }
  }
  return routes;
}

async function findVueFiles(basePath: string, type: "pages" | "components"): Promise<string[]> {
  const vuePath = path.join(basePath, "resources", "js", type);
  if (!fs.existsSync(vuePath)) return [];

  const files = await glob("**/*.vue", { cwd: vuePath });
  return files;
}

// ============================================================================
// Report Generation
// ============================================================================

function generateAnalysisReport(analysis: ProjectAnalysis): string {
  let report = "## Projekt-Analyse\n\n";

  report += "### Models\n";
  if (analysis.models.length === 0) {
    report += "- Keine Models gefunden\n";
  } else {
    for (const model of analysis.models) {
      report += `- **${model.name}** (${model.path})\n`;
      if (model.relations.length > 0) {
        report += `  - Relations: ${model.relations.join(", ")}\n`;
      }
    }
  }

  report += "\n### Migrations\n";
  if (analysis.migrations.length === 0) {
    report += "- Keine Migrations gefunden\n";
  } else {
    for (const migration of analysis.migrations) {
      report += `- \`${migration.table}\` (${migration.name})\n`;
    }
  }

  report += "\n### Controllers\n";
  if (analysis.controllers.length === 0) {
    report += "- Keine Controllers gefunden\n";
  } else {
    for (const controller of analysis.controllers) {
      report += `- **${controller.name}**\n`;
      report += `  - Methods: ${controller.methods.join(", ")}\n`;
    }
  }

  report += "\n### Routes\n";
  if (analysis.routes.length === 0) {
    report += "- Keine Routes gefunden\n";
  } else {
    for (const route of analysis.routes) {
      report += `- \`${route.method} ${route.uri}\` → ${route.controller}@${route.action}\n`;
    }
  }

  report += "\n### Vue Pages\n";
  if (analysis.vuePages.length === 0) {
    report += "- Keine Pages gefunden\n";
  } else {
    for (const page of analysis.vuePages) {
      report += `- ${page}\n`;
    }
  }

  report += "\n### Vue Components\n";
  if (analysis.vueComponents.length === 0) {
    report += "- Keine Components gefunden\n";
  } else {
    report += `- ${analysis.vueComponents.length} Components gefunden\n`;
  }

  return report;
}

function generateTicketsTable(tickets: Ticket[]): string {
  let table = "## Ticket-Vorschläge\n\n";
  table += "| # | Titel | Dauer | Labels | Kontext |\n";
  table += "|---|-------|-------|--------|--------|\n";

  tickets.forEach((ticket, index) => {
    table += `| ${index + 1} | ${ticket.title} | ${ticket.estimate} | ${ticket.labels.join(", ")} | ${ticket.context.join(", ")} |\n`;
  });

  table += "\n### Details\n\n";

  tickets.forEach((ticket, index) => {
    table += `#### ${index + 1}. ${ticket.title}\n`;
    table += `**Dauer:** ${ticket.estimate}\n`;
    table += `**Labels:** ${ticket.labels.join(", ")}\n\n`;
    table += `**Beschreibung:**\n${ticket.description}\n\n`;
    table += `**Checkliste:**\n`;
    for (const item of ticket.checklist) {
      table += `- [ ] ${item}\n`;
    }
    table += "\n";
  });

  return table;
}

// ============================================================================
// Tool Definitions
// ============================================================================

const tools: Tool[] = [
  {
    name: "inspect",
    description: `Scannt das aktuelle Laravel-Projekt und erfasst den IST-Zustand.
    
Analysiert:
- Models und deren Relations
- Migrations (Datenbankstruktur)
- Controllers und deren Methods
- Routes
- Vue Pages und Components

Fragt dann nach:
- Aktueller Stand aus deiner Sicht
- Zielzustand (was soll erreicht werden)

Output: project_context.json`,
    inputSchema: {
      type: "object",
      properties: {
        projectPath: {
          type: "string",
          description: "Pfad zum Projekt (default: aktuelles Verzeichnis)",
          default: ".",
        },
        currentState: {
          type: "string",
          description: "Deine Beschreibung des aktuellen Stands",
        },
        targetState: {
          type: "string",
          description: "Was soll erreicht werden?",
        },
      },
      required: ["currentState", "targetState"],
    },
  },
  {
    name: "plan",
    description: `Erstellt Tickets basierend auf dem project_context.

Analysiert:
- Gap zwischen IST und SOLL
- Benötigte Änderungen an DB, Backend, Frontend
- Dependencies zwischen Tasks

Generiert Tickets mit:
- 4h oder 8h Schätzung
- Labels (Backend, Frontend, Testing, Database)
- Technische Checkliste
- Betroffene Dateien/Pfade

Output: tickets_draft.json`,
    inputSchema: {
      type: "object",
      properties: {
        clarifications: {
          type: "object",
          description: "Antworten auf Rückfragen aus dem vorherigen Durchlauf",
          additionalProperties: { type: "string" },
        },
      },
    },
  },
  {
    name: "export",
    description: `Exportiert die finalen Tickets als JSON.

Zeigt nochmal die Übersicht und fragt nach Bestätigung/Änderungen.

Output: tickets_final.json im Projektverzeichnis`,
    inputSchema: {
      type: "object",
      properties: {
        modifications: {
          type: "array",
          description: "Änderungen an Tickets (optional)",
          items: {
            type: "object",
            properties: {
              ticketIndex: { type: "number" },
              field: { type: "string" },
              newValue: { type: "string" },
            },
          },
        },
        confirm: {
          type: "boolean",
          description: "Bestätigung für Export",
          default: false,
        },
      },
    },
  },
];

// ============================================================================
// Prompt Definitions
// ============================================================================

const prompts: Prompt[] = [
  {
    name: "project:inspect",
    description: "Projekt analysieren und IST/SOLL-Zustand erfassen",
    arguments: [
      {
        name: "projectPath",
        description: "Pfad zum Projekt (default: aktuelles Verzeichnis)",
        required: false,
      },
      {
        name: "currentState",
        description: "Beschreibung des aktuellen Stands",
        required: true,
      },
      {
        name: "targetState",
        description: "Was soll erreicht werden?",
        required: true,
      },
    ],
  },
  {
    name: "project:plan",
    description: "Tickets basierend auf dem Projekt-Context generieren",
    arguments: [
      {
        name: "clarifications",
        description: "Antworten auf Rückfragen (z.B. Datenmodell, Relations, UI-Komponenten)",
        required: false,
      },
    ],
  },
  {
    name: "project:export",
    description: "Finale Tickets als JSON exportieren",
    arguments: [
      {
        name: "confirm",
        description: "Auf 'true' setzen um Export zu bestätigen",
        required: false,
      },
    ],
  },
];

// ============================================================================
// Tool Handlers
// ============================================================================

async function handleInspect(args: {
  projectPath?: string;
  currentState: string;
  targetState: string;
}): Promise<string> {
  const projectPath = path.resolve(args.projectPath || ".");

  if (!fs.existsSync(projectPath)) {
    return `❌ Projektpfad nicht gefunden: ${projectPath}`;
  }

  const analysis = await analyzeProject(projectPath);

  currentProjectContext = {
    projectPath,
    currentState: args.currentState,
    targetState: args.targetState,
    analysis,
    createdAt: new Date().toISOString(),
  };

  // Save context
  const contextPath = path.join(projectPath, "project_context.json");
  fs.writeFileSync(contextPath, JSON.stringify(currentProjectContext, null, 2));

  let response = `✅ Projekt analysiert: ${projectPath}\n\n`;
  response += generateAnalysisReport(analysis);
  response += `\n---\n\n`;
  response += `**Dein Stand:** ${args.currentState}\n\n`;
  response += `**Ziel:** ${args.targetState}\n\n`;
  response += `📁 Context gespeichert: project_context.json\n\n`;
  response += `➡️ Nächster Schritt: Rufe \`plan\` auf, um Tickets zu generieren.`;

  return response;
}

async function handlePlan(args: {
  clarifications?: Record<string, string>;
}): Promise<string> {
  if (!currentProjectContext) {
    // Try to load from file
    const contextPath = path.join(process.cwd(), "project_context.json");
    if (fs.existsSync(contextPath)) {
      currentProjectContext = JSON.parse(fs.readFileSync(contextPath, "utf-8"));
    } else {
      return `❌ Kein Projekt-Context gefunden. Bitte zuerst \`inspect\` ausführen.`;
    }
  }

  const ctx = currentProjectContext!;
  const tickets: Ticket[] = [];

  // Intelligente Ticket-Generierung basierend auf Gap-Analyse
  // Dies ist ein vereinfachtes Beispiel - in der Praxis würde Claude
  // die eigentliche Planung übernehmen

  const response = `## Gap-Analyse

**IST:** ${ctx.currentState}
**SOLL:** ${ctx.targetState}

### Vorhandene Struktur:
- ${ctx.analysis.models.length} Models: ${ctx.analysis.models.map((m) => m.name).join(", ") || "keine"}
- ${ctx.analysis.migrations.length} Migrations
- ${ctx.analysis.controllers.length} Controllers
- ${ctx.analysis.vuePages.length} Vue Pages

---

## Rückfragen für die Planung

Bitte beantworte folgende Fragen, damit ich präzise Tickets erstellen kann:

1. **Datenmodell:** Welche neuen Entitäten/Tabellen werden benötigt?
2. **Relations:** Wie hängen die Entitäten zusammen?
3. **UI-Komponenten:** Welche Views/Seiten werden benötigt?
4. **Priorität:** Was ist der kritische Pfad (MVP)?

Rufe \`plan\` erneut mit deinen Antworten als \`clarifications\` auf.

---

**Beispiel für Tickets-Struktur:**

| # | Titel | Dauer | Labels |
|---|-------|-------|--------|
| 1 | Model + Migration erstellen | 4h | Database, Backend |
| 2 | Controller mit CRUD | 4h | Backend |
| 3 | Pest Tests für Controller | 4h | Testing |
| 4 | Vue Page mit Formular | 8h | Frontend |
| 5 | Integration + E2E Test | 4h | Testing, Frontend |

➡️ Gib mir mehr Details zum Zielzustand, dann generiere ich konkrete Tickets.`;

  return response;
}

async function handleExport(args: {
  modifications?: Array<{ ticketIndex: number; field: string; newValue: string }>;
  confirm?: boolean;
}): Promise<string> {
  if (!currentTicketsDraft) {
    return `❌ Keine Tickets zum Exportieren. Bitte zuerst \`plan\` ausführen.`;
  }

  if (!args.confirm) {
    return `${generateTicketsTable(currentTicketsDraft.tickets)}

---

Bestätige mit \`export\` und \`confirm: true\` um die Tickets zu speichern.

Du kannst vorher noch Änderungen vornehmen mit \`modifications\`.`;
  }

  // Apply modifications
  if (args.modifications) {
    for (const mod of args.modifications) {
      if (currentTicketsDraft.tickets[mod.ticketIndex]) {
        (currentTicketsDraft.tickets[mod.ticketIndex] as any)[mod.field] = mod.newValue;
      }
    }
  }

  // Export
  const exportPath = path.join(
    currentProjectContext?.projectPath || process.cwd(),
    "tickets_final.json"
  );

  const exportData = currentTicketsDraft.tickets.map((t) => ({
    title: t.title,
    description: `${t.description}\n\n## Checkliste\n${t.checklist.map((c) => `- [ ] ${c}`).join("\n")}`,
    estimate: t.estimate,
    labels: t.labels,
  }));

  fs.writeFileSync(exportPath, JSON.stringify(exportData, null, 2));

  return `✅ ${exportData.length} Tickets exportiert nach: ${exportPath}

\`\`\`json
${JSON.stringify(exportData, null, 2)}
\`\`\`

📁 Diese Datei kann versioniert werden als Planungs-Dokumentation.

➡️ Nächste Schritte:
- Nutze dein GitLab MCP um Issues aus tickets_final.json zu erstellen
- Nutze dein Todoist MCP um Tasks aus tickets_final.json zu erstellen`;
}



// ============================================================================
// Server Setup
// ============================================================================

const server = new Server(
  {
    name: "project-planner-mcp",
    version: "1.0.0",
  },
  {
    capabilities: {
      tools: {},
      prompts: {},
    },
  }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools,
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    let result: string;

    switch (name) {
      case "inspect":
        result = await handleInspect(args as any);
        break;
      case "plan":
        result = await handlePlan(args as any);
        break;
      case "export":
        result = await handleExport(args as any);
        break;
      default:
        result = `Unknown tool: ${name}`;
    }

    return {
      content: [{ type: "text", text: result }],
    };
  } catch (error) {
    return {
      content: [{ type: "text", text: `Error: ${error}` }],
      isError: true,
    };
  }
});

server.setRequestHandler(ListPromptsRequestSchema, async () => ({
  prompts,
}));

server.setRequestHandler(GetPromptRequestSchema, async (request) => {
  const { name, arguments: promptArgs } = request.params;
  const prompt = prompts.find((p) => p.name === name);

  if (!prompt) {
    throw new Error(`Unknown prompt: ${name}`);
  }

  let messageContent: string;

  switch (name) {
    case "project:inspect": {
      const projectPath = promptArgs?.projectPath || ".";
      const currentState = promptArgs?.currentState || "[Bitte beschreiben]";
      const targetState = promptArgs?.targetState || "[Bitte beschreiben]";
      messageContent = `Bitte analysiere das Laravel-Projekt und erfasse den Zustand.

**Projektpfad:** ${projectPath}
**Aktueller Stand:** ${currentState}
**Zielzustand:** ${targetState}

Nutze das \`inspect\` Tool mit diesen Parametern:
- projectPath: "${projectPath}"
- currentState: "${currentState}"
- targetState: "${targetState}"`;
      break;
    }

    case "project:plan": {
      const clarifications = promptArgs?.clarifications || "";
      messageContent = `Bitte erstelle Tickets basierend auf dem vorhandenen Projekt-Context.

${clarifications ? `**Zusätzliche Informationen:**\n${clarifications}\n\n` : ""}Nutze das \`plan\` Tool${clarifications ? ` mit clarifications` : ""} um die Tickets zu generieren.`;
      break;
    }

    case "project:export": {
      const confirm = promptArgs?.confirm === "true";
      messageContent = `Bitte exportiere die finalen Tickets.

${confirm ? "**Bestätigung:** Export wurde bestätigt.\n\n" : ""}Nutze das \`export\` Tool${confirm ? " mit confirm: true" : ""} um die Tickets zu exportieren.`;
      break;
    }

    default:
      throw new Error(`Unknown prompt: ${name}`);
  }

  return {
    description: prompt.description,
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: messageContent,
        },
      },
    ],
  };
});

// ============================================================================
// Main
// ============================================================================

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Project Planner MCP Server running on stdio");
}

main().catch(console.error);
