import { CsvError, escapeFormula, parseCsv, unescapeFormula, writeCsv } from './csv.js';
import type { ExportedProjectDto } from './dto/export.dto.js';
import { TransferFormat } from './dto/transfer-query.dto.js';

const CSV_COLUMNS = [
  'projectNumber',
  'project',
  'projectDescription',
  'title',
  'description',
  'status',
  'dueDate',
  'assigneeId',
] as const;

type Column = (typeof CSV_COLUMNS)[number];

export interface Draft {
  where: string;
  values: Record<string, unknown>;
}

export interface ProjectDraft extends Draft {
  tasks: Draft[];
}

export interface FileContent {
  projects: ProjectDraft[];
  problems: string[];
}

export class UnreadableFile extends Error {}

export function writeProjects(projects: ExportedProjectDto[], format: TransferFormat): string {
  if (format === TransferFormat.json) return `${JSON.stringify({ projects }, null, 2)}\n`;

  const rows = projects.flatMap((project, index) => {
    const owner = [String(index + 1), escapeFormula(project.name), escapeFormula(project.description ?? '')];
    if (project.tasks.length === 0) return [[...owner, '', '', '', '', '']];
    return project.tasks.map((task) => [
      ...owner,
      escapeFormula(task.title),
      escapeFormula(task.description ?? ''),
      task.status,
      task.dueDate ?? '',
      task.assigneeId ?? '',
    ]);
  });
  return writeCsv([[...CSV_COLUMNS], ...rows]);
}

export function readProjects(text: string, format: TransferFormat): FileContent {
  return format === TransferFormat.json ? readJson(text) : readCsv(text);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function readJson(text: string): FileContent {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new UnreadableFile('The file is not valid JSON');
  }
  if (!isRecord(data) || !Array.isArray(data['projects']) || Object.keys(data).length !== 1) {
    throw new UnreadableFile('The file must be an object with only a "projects" list');
  }

  const projects = data['projects'].map((project: unknown, index) => {
    const where = `projects[${index}]`;
    if (!isRecord(project)) throw new UnreadableFile(`${where} must be an object`);
    const { tasks = [], ...values } = project;
    if (!Array.isArray(tasks)) throw new UnreadableFile(`${where}.tasks must be a list`);
    return {
      where,
      values,
      tasks: tasks.map((task: unknown, position) => {
        const place = `${where}.tasks[${position}]`;
        if (!isRecord(task)) throw new UnreadableFile(`${place} must be an object`);
        return { where: place, values: task };
      }),
    };
  });
  return { projects, problems: [] };
}

function readCsv(text: string): FileContent {
  let records: string[][];
  try {
    records = parseCsv(text);
  } catch (error) {
    if (error instanceof CsvError) throw new UnreadableFile(`The file is not valid CSV, ${error.message}`);
    throw error;
  }

  const [header = [], ...rows] = records;
  if (header.length !== CSV_COLUMNS.length || CSV_COLUMNS.some((column) => !header.includes(column))) {
    throw new UnreadableFile(`The first row must name these columns, ${CSV_COLUMNS.join(', ')}`);
  }

  const projects = new Map<string, ProjectDraft>();
  const problems: string[] = [];
  rows.forEach((row, index) => {
    const where = `row ${index + 2}`;
    if (row.length !== header.length) throw new UnreadableFile(`${where} has ${row.length} cells instead of ${header.length}`);
    const cell = (column: Column) => row[header.indexOf(column)] as string;
    const optional = (column: Column) => unescapeFormula(cell(column)) || undefined;

    const number = cell('projectNumber').trim();
    if (number === '') {
      problems.push(`${where}: projectNumber is empty`);
      return;
    }
    const values = { name: unescapeFormula(cell('project')), description: optional('projectDescription') };
    let project = projects.get(number);
    if (!project) {
      project = { where, values, tasks: [] };
      projects.set(number, project);
    } else if (project.values['name'] !== values.name || project.values['description'] !== values.description) {
      problems.push(`${where}: project ${number} has another name or description than in ${project.where}`);
    }

    const taskColumns: Column[] = ['title', 'description', 'status', 'dueDate', 'assigneeId'];
    if (taskColumns.every((column) => cell(column) === '')) return;
    project.tasks.push({
      where,
      values: {
        title: unescapeFormula(cell('title')),
        description: optional('description'),
        status: optional('status'),
        dueDate: optional('dueDate'),
        assigneeId: optional('assigneeId'),
      },
    });
  });
  return { projects: [...projects.values()], problems };
}
