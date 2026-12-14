import type { AboutService, NodeDescriptor } from '@area/contracts';
import { computed } from 'vue';
import { useAbout } from '../api/about';
import { useLocale } from '../i18n';
import { localize } from '../i18n/translated';

export interface CatalogueNode {
  id: string;
  kind: 'action' | 'reaction';
  /** Node label in the UI language. */
  label: string;
  service: { name: string; label: string; color: string; available: boolean };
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
    };
  }

  /** What a new node may be: available services, nothing deprecated. */
  const offered = (kind: 'action' | 'reaction') =>
    [...nodes.value.values()].filter(
      (node) => node.kind === kind && node.service.available && !node.descriptor.deprecated,
    );

  return { about, nodes, offered };
}
