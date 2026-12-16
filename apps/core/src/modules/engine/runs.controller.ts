import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser, type Principal } from '@area/auth-kit';
import { listRunsQuery, type RunPage, runPage } from '@area/contracts';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { ApiProblems } from '#modules/gateway/http/api-problems.decorator.ts';
import { RunHistoryService } from './run-history.service.ts';

class RunPageDto extends createZodDto(runPage) {}
class ListRunsQueryDto extends createZodDto(listRunsQuery) {}
class WorkflowIdParams extends createZodDto(z.object({ id: z.uuid() })) {}

const UNAUTHORIZED = '`unauthorized`: no valid session';

/**
 * Run history and inspection (ADR-0024, epic #225): what ran, what each node received, produced
 * and decided. Every route needs a session; another user's workflow or run answers 404.
 */
@ApiTags('Runs')
@Controller()
export class RunsController {
  constructor(private readonly runs: RunHistoryService) {}

  /** A workflow's runs, newest first, one page at a time. Summaries only: no payload. */
  @Get('workflows/:id/runs')
  @ApiOkResponse({ type: RunPageDto })
  @ApiProblems({
    400: '`invalid_cursor`: the cursor was not returned by this API',
    401: UNAUTHORIZED,
    404: '`not_found`: no such workflow, or it belongs to someone else',
  })
  list(
    @CurrentUser() user: Principal,
    @Param() { id }: WorkflowIdParams,
    @Query() query: ListRunsQueryDto,
  ): Promise<RunPage> {
    return this.runs.list(user.userId, id, query);
  }
}
