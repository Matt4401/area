import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiAcceptedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser, type Principal } from '@area/auth-kit';
import {
  attemptQuery,
  listRunsQuery,
  type NodeInspection,
  nodeId,
  nodeInspection,
  type RunDetail,
  type RerunResponse,
  rerunRequest,
  rerunResponse,
  type RunPage,
  runDetail,
  runPage,
} from '@area/contracts';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { ApiProblems } from '#modules/gateway/http/api-problems.decorator.ts';
import { EngineService } from './engine.service.ts';
import { RunHistoryService } from './run-history.service.ts';

class RunPageDto extends createZodDto(runPage) {}
class ListRunsQueryDto extends createZodDto(listRunsQuery) {}
class WorkflowIdParams extends createZodDto(z.object({ id: z.uuid() })) {}
class RunDetailDto extends createZodDto(runDetail) {}
class NodeInspectionDto extends createZodDto(nodeInspection) {}
class AttemptQueryDto extends createZodDto(attemptQuery) {}
class RunIdParams extends createZodDto(z.object({ id: z.uuid() })) {}
class RerunDto extends createZodDto(rerunRequest) {}
class RerunResponseDto extends createZodDto(rerunResponse) {}
class RunNodeParams extends createZodDto(z.object({ id: z.uuid(), nodeId })) {}

const UNAUTHORIZED = '`unauthorized`: no valid session';
const RUN_NOT_FOUND =
  '`not_found`: no such run, or it belongs to someone else, or the run has no such attempt';

/**
 * Run history and inspection (ADR-0024, epic #225): what ran, what each node received, produced
 * and decided. Every route needs a session; another user's workflow or run answers 404.
 */
@ApiTags('Runs')
@Controller()
export class RunsController {
  constructor(
    private readonly runs: RunHistoryService,
    private readonly engine: EngineService,
  ) {}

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

  /**
   * The run, its attempts, and every node of the attempt's graph with status, timings, error and
   * the branch a condition took. No payload: one cheap call colours the canvas; poll it while
   * the run is `running`.
   */
  @Get('runs/:id')
  @ApiOkResponse({ type: RunDetailDto })
  @ApiProblems({ 401: UNAUTHORIZED, 404: RUN_NOT_FOUND })
  detail(
    @CurrentUser() user: Principal,
    @Param() { id }: RunIdParams,
    @Query() { attempt }: AttemptQueryDto,
  ): Promise<RunDetail> {
    return this.runs.detail(user.userId, id, attempt);
  }

  /**
   * One node of one attempt: input, output, decision with each rule, error, tries and logs. A
   * truncated payload keeps only its size; a purged one is null with `purgedAt` set.
   */
  @Get('runs/:id/nodes/:nodeId')
  @ApiOkResponse({ type: NodeInspectionDto })
  @ApiProblems({ 401: UNAUTHORIZED, 404: RUN_NOT_FOUND + ', or its graph has no such node' })
  inspect(
    @CurrentUser() user: Principal,
    @Param() params: RunNodeParams,
    @Query() { attempt }: AttemptQueryDto,
  ): Promise<NodeInspection> {
    return this.runs.inspect(user.userId, params.id, params.nodeId, attempt);
  }

  /**
   * Starts a new attempt of a run that ended; earlier attempts stay readable. `all` replays the
   * trigger payload through every node and repeats their side effects; `failed` resumes at the
   * failed node and reuses what succeeded. Poll `GET /api/runs/{id}` until the attempt ends.
   */
  @Post('runs/:id/rerun')
  @HttpCode(202)
  @ApiAcceptedResponse({ type: RerunResponseDto })
  @ApiProblems({
    401: UNAUTHORIZED,
    404: '`not_found`: no such run, or it belongs to someone else',
    409: '`run_running`: the current attempt has not ended; `run_nothing_failed`: mode `failed` on a run that succeeded; `run_payload_unavailable`: the trigger payload or an output it needs was purged or truncated',
    422: '`rerun_option_not_allowed`: `useCurrentVersion` with mode `failed`; `workflow_not_runnable`: `useCurrentVersion` on a deleted workflow or a draft',
  })
  rerun(
    @CurrentUser() user: Principal,
    @Param() { id }: RunIdParams,
    @Body() body: RerunDto,
  ): Promise<RerunResponse> {
    return this.engine.rerun(user.userId, id, body);
  }
}
