import type { ExportedProjectDto } from './dto/export.dto.js';
import { TransferFormat } from './dto/transfer-query.dto.js';
import { UnreadableFile, readProjects, writeProjects } from './transfer-file.js';

const projects: ExportedProjectDto[] = [
  {
    name: '=Launch, "phase one"',
    description: 'two\nlines',
    tasks: [
      { title: '-first', description: null, status: 'TODO', dueDate: '2026-12-01T09:00:00.000Z', assigneeId: null },
      { title: 'second', description: 'with, comma', status: 'DONE', dueDate: null, assigneeId: 'user-1' },
    ],
  },
  { name: 'Empty', description: null, tasks: [] },
  { name: 'Empty', description: null, tasks: [] },
];

const valuesOf = (format: TransferFormat) =>
  readProjects(writeProjects(projects, format), format).projects.map(({ values, tasks }) => ({
    ...values,
    tasks: tasks.map((task) => task.values),
  }));

describe('transfer file', () => {
  it.each(Object.values(TransferFormat))('reads back every project and task written as %s', (format) => {
    const read = valuesOf(format);

    expect(read).toHaveLength(3);
    expect(read[0]).toMatchObject({ name: '=Launch, "phase one"', description: 'two\nlines' });
    expect(read[0]?.tasks[0]).toMatchObject({ title: '-first', status: 'TODO', dueDate: '2026-12-01T09:00:00.000Z' });
    expect(read[0]?.tasks[1]).toMatchObject({ title: 'second', description: 'with, comma', assigneeId: 'user-1' });
    expect(read.slice(1).map(({ tasks }) => tasks)).toEqual([[], []]);
  });

  it('never writes a cell that a spreadsheet would run', () => {
    const csv = writeProjects(projects, TransferFormat.csv);

    expect(csv).toContain("'=Launch");
    expect(csv).toContain("'-first");
  });

  it('accepts the columns in any order', () => {
    const csv = 'title,project,projectNumber,projectDescription,description,status,dueDate,assigneeId\nA task,Board,7,,,,,\n';

    expect(readProjects(csv, TransferFormat.csv).projects).toMatchObject([
      { values: { name: 'Board' }, tasks: [{ values: { title: 'A task' } }] },
    ]);
  });

  it('reports a row without project number and a project described in two ways', () => {
    const header = 'projectNumber,project,projectDescription,title,description,status,dueDate,assigneeId';
    const csv = `${header}\n,Lost,,t,,,,\n1,Board,,a,,,,\n1,Other,,b,,,,\n`;

    expect(readProjects(csv, TransferFormat.csv).problems).toEqual([
      'row 2: projectNumber is empty',
      'row 4: project 1 has another name or description than in row 3',
    ]);
  });

  it.each([
    [TransferFormat.json, 'not json'],
    [TransferFormat.json, '[]'],
    [TransferFormat.json, '{"projects": [], "extra": 1}'],
    [TransferFormat.json, '{"projects": [1]}'],
    [TransferFormat.json, '{"projects": [{"name": "x", "tasks": {}}]}'],
    [TransferFormat.json, '{"projects": [{"name": "x", "tasks": ["t"]}]}'],
    [TransferFormat.csv, ''],
    [TransferFormat.csv, 'title\nx\n'],
    [TransferFormat.csv, 'projectNumber,project,projectDescription,title,description,status,dueDate,assigneeId\n1,short\n'],
  ])('refuses an unreadable %s file %j', (format, text) => {
    expect(() => readProjects(text, format)).toThrow(UnreadableFile);
  });
});
