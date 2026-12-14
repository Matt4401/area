import { Injectable } from '@nestjs/common';
import type { NodeCatalogue } from '@area/contracts';
import { CatalogReader } from '#modules/catalog/catalog.reader.ts';

/** What the validators need to know about the nodes a workflow uses. */
export interface CatalogueView {
  nodes: NodeCatalogue;
  /** Services whose connector has not been heard from recently. */
  unavailable: ReadonlySet<string>;
}

/** The workflow module's view of the catalogue; an abstract class so it is also the DI token. */
export abstract class CatalogueProvider {
  abstract view(refs: readonly string[]): Promise<CatalogueView>;
}

/** Backed by the catalog module's reader (ADR-0020). */
@Injectable()
export class CatalogReaderProvider extends CatalogueProvider {
  constructor(private readonly reader: CatalogReader) {
    super();
  }

  async view(refs: readonly string[]): Promise<CatalogueView> {
    const nodes: NodeCatalogue = {};
    const services = new Set<string>();
    for (const ref of new Set(refs)) {
      const found = await this.reader.node(ref);
      if (!found) continue;
      nodes[ref] = { kind: found.kind, node: found.node };
      services.add(found.service);
    }
    const unavailable = new Set<string>();
    for (const service of services)
      if (!(await this.reader.isAvailable(service))) unavailable.add(service);
    return { nodes, unavailable };
  }
}
