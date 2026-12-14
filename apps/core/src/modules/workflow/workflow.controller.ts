import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser, type Principal } from '@area/auth-kit';
import {
  createWorkflowRequest,
  replaceWorkflowRequest,
  setWorkflowEnabledRequest,
  type WorkflowResponse,
  type WorkflowSummary,
  workflowResponse,
  workflowSummary,
} from '@area/contracts';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { ApiProblems } from '#modules/gateway/http/api-problems.decorator.ts';
import { WorkflowService } from './workflow.service.ts';

class CreateWorkflowDto extends createZodDto(createWorkflowRequest) {}
class ReplaceWorkflowDto extends createZodDto(replaceWorkflowRequest) {}
class SetEnabledDto extends createZodDto(setWorkflowEnabledRequest) {}
class WorkflowDto extends createZodDto(workflowResponse) {}
class WorkflowSummaryDto extends createZodDto(workflowSummary) {}
class IdParams extends createZodDto(z.object({ id: z.uuid() })) {}

const UNAUTHORIZED = '`unauthorized`: no valid session';
const NOT_FOUND = '`not_found`: no such workflow, or it belongs to someone else';
const INVALID = '`workflow_invalid`: the workflow does not validate; `workflowErrors` says why';

/** A user's workflows (ADR-0022). Every route needs a session; another user's id answers 404. */
@ApiTags('Workflows')
@Controller('workflows')
export class WorkflowController {
  constructor(private readonly workflows: WorkflowService) {}

  /** Stores a workflow; one that does not validate is stored as a draft, its `errors` listed. */
  @Post()
  @ApiCreatedResponse({ type: WorkflowDto })
  @ApiProblems({
    401: UNAUTHORIZED,
    409: '`workflow_limit`: the user already has the most workflows allowed',
  })
  create(
    @CurrentUser() user: Principal,
    @Body() body: CreateWorkflowDto,
  ): Promise<WorkflowResponse> {
    return this.workflows.create(user.userId, body);
  }

  @Get()
  @ApiOkResponse({ type: [WorkflowSummaryDto], description: 'Newest first, without the graph' })
  @ApiProblems({ 401: UNAUTHORIZED })
  list(@CurrentUser() user: Principal): Promise<WorkflowSummary[]> {
    return this.workflows.list(user.userId);
  }

  /** The workflow with its validation `errors`, computed against the current catalogue. */
  @Get(':id')
  @ApiOkResponse({ type: WorkflowDto })
  @ApiProblems({ 401: UNAUTHORIZED, 404: NOT_FOUND })
  get(@CurrentUser() user: Principal, @Param() { id }: IdParams): Promise<WorkflowResponse> {
    return this.workflows.get(user.userId, id);
  }

  /** Replaces name and graph; `version` must be the one the client read. */
  @Put(':id')
  @ApiOkResponse({ type: WorkflowDto })
  @ApiProblems({
    401: UNAUTHORIZED,
    404: NOT_FOUND,
    409: '`workflow_stale`: the version is behind, reload the workflow',
    422: INVALID + ' (only on an enabled workflow)',
  })
  replace(
    @CurrentUser() user: Principal,
    @Param() { id }: IdParams,
    @Body() body: ReplaceWorkflowDto,
  ): Promise<WorkflowResponse> {
    return this.workflows.replace(user.userId, id, body);
  }

  /** Enables or disables. Enabling validates again and is refused unless the workflow is valid. */
  @Patch(':id')
  @ApiOkResponse({ type: WorkflowDto })
  @ApiProblems({ 401: UNAUTHORIZED, 404: NOT_FOUND, 422: INVALID })
  setEnabled(
    @CurrentUser() user: Principal,
    @Param() { id }: IdParams,
    @Body() { enabled }: SetEnabledDto,
  ): Promise<WorkflowResponse> {
    return this.workflows.setEnabled(user.userId, id, enabled);
  }

  /** Soft-deletes and disables. */
  @Delete(':id')
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiProblems({ 401: UNAUTHORIZED, 404: NOT_FOUND })
  remove(@CurrentUser() user: Principal, @Param() { id }: IdParams): Promise<void> {
    return this.workflows.remove(user.userId, id);
  }
}
