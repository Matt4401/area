import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { type ListRunsQuery, type RunPage } from '@area/contracts';
import { z } from 'zod';
import { WorkflowReader } from '#modules/workflow/workflow.reader.ts';
import { type RunCursor, RunHistoryRepository } from './run-history.repository.ts';

const cursorShape = z.strictObject({ startedAt: z.string().min(1).max(64), id: z.uuid() });

/** The opaque `nextCursor`: base64url JSON, so clients never build or parse one. */
export const encodeCursor = (cursor: RunCursor): string =>
  Buffer.from(JSON.stringify(cursor)).toString('base64url');

export function decodeCursor(text: string): RunCursor {
  try {
    const parsed = cursorShape.safeParse(JSON.parse(Buffer.from(text, 'base64url').toString()));
    if (parsed.success && !Number.isNaN(Date.parse(parsed.data.startedAt))) return parsed.data;
  } catch {
    // Not JSON: same answer as a wrong shape.
  }
  throw new BadRequestException({
    code: 'invalid_cursor',
    message: 'The cursor is not one this API returned: start again from the first page',
  });
}

export const workflowNotFound = () =>
  new NotFoundException({ code: 'not_found', message: 'No such workflow' });

/** The run history API (epic #225). Every read checks ownership first: a stranger gets 404. */
@Injectable()
export class RunHistoryService {
  constructor(
    private readonly workflows: WorkflowReader,
    private readonly history: RunHistoryRepository,
  ) {}

  async list(userId: string, workflowId: string, query: ListRunsQuery): Promise<RunPage> {
    if (!(await this.workflows.owns(userId, workflowId))) throw workflowNotFound();
    const page = await this.history.list(workflowId, {
      limit: query.limit,
      status: query.status,
      after: query.cursor === undefined ? undefined : decodeCursor(query.cursor),
    });
    return { items: page.items, nextCursor: page.next && encodeCursor(page.next) };
  }
}
