import type {
  AboutService,
  NodeCatalogue,
  NodeDescriptor,
  ReferenceCatalogue,
} from '@area/contracts';
import { computed } from 'vue';
import { useAbout } from '../api/about';
import { useLocale } from '../i18n';
import { localize } from '../i18n/translated';

export interface CatalogueNode {
  id: string;
  kind: 'action' | 'reaction';
  /** Node label in the UI language. */
  label: string;
  description: string;
  service: {
    name: string;
    label: string;
    color: string;
    available: boolean;
    /** The user needs an account connection (ADR-0023) for it to run. */
    oauth: boolean;
  };
  descriptor: NodeDescriptor;
}

/** about.json as the Builder reads it: nodes by id, in the interface language. */
export function useCatalogue() {
  const about = useAbout();
  const lang = useLocale();

  const nodes = computed(() => {
    const byId = new Map<string, CatalogueNode>();
    for (const service of about.data.value?.services ?? []) {
      const info = describe(service);
      for (const [kind, list] of [
        ['action', service.actions],
        ['reaction', service.reactions],
      ] as const)
        for (const descriptor of list)
          byId.set(descriptor.id, {
            id: descriptor.id,
            kind,
            label: localize(descriptor.label, lang()).text,
            description: localize(descriptor.description, lang()).text,
            service: info,
            descriptor,
          });
    }
    return byId;
  });

  function describe(service: AboutService) {
    return {
      name: service.name,
      label: localize(service.displayName, lang()).text,
      color: service.color,
      available: service.available,
      oauth: service.auth.type === 'oauth2',
    };
  }

  /** What a new node may be: available services, nothing deprecated. */
  const offered = (kind: 'action' | 'reaction') =>
    [...nodes.value.values()].filter(
      (node) => node.kind === kind && node.service.available && !node.descriptor.deprecated,
    );

  /** The same nodes in the shape of the shared validator (`validateCatalogue`). */
  const forValidation = computed<NodeCatalogue>(() =>
    Object.fromEntries(
      [...nodes.value.values()].map((node) => [
        node.id,
        { kind: node.kind, node: node.descriptor },
      ]),
    ),
  );

  /** Declared outputs by node id, for `validateReferences`. */
  const forReferences = computed<ReferenceCatalogue>(() =>
    Object.fromEntries([...nodes.value.values()].map((node) => [node.id, node.descriptor.outputs])),
  );

  return { about, nodes, offered, forValidation, forReferences };
}
