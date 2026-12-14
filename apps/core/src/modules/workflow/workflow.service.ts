import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  type CreateWorkflowRequest,
  MAX_WORKFLOWS_PER_USER,
  type ReplaceWorkflowRequest,
  type WorkflowError,
  type WorkflowGraph,
  type WorkflowLayout,
  type WorkflowResponse,
  type WorkflowSummary,
  validateCatalogue,
  validateReferences,
  validateStructure,
} from '@area/contracts';
import { CatalogueProvider } from './catalogue.provider.ts';
import { type Workflow, WorkflowRepository } from './workflow.repository.ts';

const notFound = () => new NotFoundException({ code: 'not_found', message: 'No such workflow' });
const stale = () =>
  new ConflictException({
    code: 'workflow_stale',
    message: 'The workflow changed since it was read: reload it',
  });
const invalid = (workflowErrors: WorkflowError[]) =>
  new UnprocessableEntityException({
    code: 'workflow_invalid',
    message: 'The workflow does not validate',
    workflowErrors,
  });

const response = (workflow: Workflow, errors: WorkflowError[]): WorkflowResponse => ({
  id: workflow.id,
  name: workflow.name,
  status: workflow.status,
  enabled: workflow.enabled,
  version: workflow.version,
  graph: workflow.graph,
  layout: workflow.layout,
  errors,
  createdAt: workflow.createdAt.toISOString(),
  updatedAt: workflow.updatedAt.toISOString(),
});

/** The positions of nodes the graph has; the others are dropped (#246). */
const placed = (graph: WorkflowGraph, layout: WorkflowLayout = {}): WorkflowLayout =>
  Object.fromEntries(Object.entries(layout).filter(([id]) => Object.hasOwn(graph.nodes, id)));

/** Rules of ADR-0022: every save validates and stores the result as `status`. */
@Injectable()
export class WorkflowService {
  constructor(
    private readonly repository: WorkflowRepository,
    private readonly catalogue: CatalogueProvider,
  ) {}

  async create(
    userId: string,
    { name, graph, layout }: CreateWorkflowRequest,
  ): Promise<WorkflowResponse> {
    if ((await this.repository.count(userId)) >= MAX_WORKFLOWS_PER_USER)
      throw new ConflictException({
        code: 'workflow_limit',
        message: `At most ${MAX_WORKFLOWS_PER_USER} workflows per user`,
      });
    const { errors } = await this.validate(graph);
    const status = errors.length ? 'draft' : 'valid';
    return response(
      await this.repository.create(userId, { name, graph, status, layout: placed(graph, layout) }),
      errors,
    );
  }

  async list(userId: string): Promise<WorkflowSummary[]> {
    return (await this.repository.list(userId)).map((row) => ({
      ...row,
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async get(userId: string, id: string): Promise<WorkflowResponse> {
    const workflow = await this.repository.byId(userId, id);
    if (!workflow) throw notFound();
    return response(workflow, (await this.validate(workflow.graph)).errors);
  }

  async replace(
    userId: string,
    id: string,
    { name, graph, layout, version }: ReplaceWorkflowRequest,
  ): Promise<WorkflowResponse> {
    const current = await this.repository.byId(userId, id);
    if (!current) throw notFound();
    if (current.version !== version) throw stale();
    const { errors } = await this.validate(graph);
    if (current.enabled && errors.length) throw invalid(errors);
    const saved = await this.repository.replace(userId, id, version, {
      name,
      graph,
      layout: placed(graph, layout),
      status: errors.length ? 'draft' : 'valid',
    });
    if (!saved.ok) throw saved.reason === 'stale' ? stale() : notFound();
    return response(saved.workflow, errors);
  }

  async setEnabled(userId: string, id: string, enabled: boolean): Promise<WorkflowResponse> {
    const current = await this.repository.byId(userId, id);
    if (!current) throw notFound();
    const { errors, unavailable } = await this.validate(current.graph);
    if (enabled && (errors.length || unavailable.length))
      throw invalid([...errors, ...unavailable]);
    const saved = await this.repository.setEnabled(
      userId,
      id,
      enabled,
      enabled ? { version: current.version } : undefined,
    );
    // Gone, or saved again since it was validated: the client reloads either way.
    if (!saved) throw (await this.repository.byId(userId, id)) ? stale() : notFound();
    return response(saved, errors);
  }

  async remove(userId: string, id: string): Promise<void> {
    if (!(await this.repository.softDelete(userId, id))) throw notFound();
  }

  /** `errors` make a draft; `unavailable` only blocks enabling, so a down connector loses no work. */
  private async validate(graph: WorkflowGraph) {
    const refs = Object.values(graph.nodes).flatMap((node) =>
      node.ref === null ? [] : [node.ref],
    );
    const { nodes, unavailable } = await this.catalogue.view(refs);
    const outputs = Object.fromEntries(
      Object.entries(nodes).map(([ref, { node }]) => [ref, node.outputs]),
    );
    const errors: WorkflowError[] = [
      ...validateStructure(graph),
      ...validateReferences(graph, outputs),
      ...validateCatalogue(graph, nodes),
    ];
    const down: WorkflowError[] = Object.entries(graph.nodes).flatMap(([nodeId, node]) => {
      const service = node.ref === null ? undefined : node.ref.split('.')[0];
      return service !== undefined && unavailable.has(service)
        ? [
            {
              code: 'service_unavailable' as const,
              nodeId,
              message: `${nodeId}: the ${service} service is unavailable.`,
            },
          ]
        : [];
    });
    return { errors, unavailable: down };
  }
}
