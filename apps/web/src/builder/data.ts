import type { OutputDescriptor } from '@area/contracts';
import { useI18n } from 'vue-i18n';
import { DEFAULT_LOCALE, isLocale } from '../i18n';
import { localize } from '../i18n/translated';
import { useBuilderStore } from '../stores/builder';
import { useCatalogue } from './catalogue';
import { earlierNodes } from './mapping';

export interface DataKey {
  /** Reference path, e.g. `trigger.title`. */
  path: string;
  node: string;
  /** "Trigger › Title". */
  label: string;
  /** The key's own label, "Title". */
  keyLabel: string;
  type: OutputDescriptor['type'];
}

/**
 * Data that steps publish (their about.json `outputs`), named in words for the
 * chips of #249 and the rules of #250.
 */
export function useDataKeys() {
  const { t, locale } = useI18n();
  const store = useBuilderStore();
  const { nodes: catalogue } = useCatalogue();
  const lang = () => (isLocale(locale.value) ? locale.value : DEFAULT_LOCALE);

  /** "Trigger" or the node's label, e.g. "Add a label". */
  function nodeName(id: string): string {
    if (id === 'trigger') return t('builder.mapping.trigger');
    const node = store.graph.nodes[id];
    if (!node || node.kind === 'condition') return id;
    return catalogue.value.get(node.ref)?.label ?? node.ref;
  }

  function outputsOf(id: string): DataKey[] {
    const node = store.graph.nodes[id];
    if (!node || node.kind === 'condition') return [];
    return (catalogue.value.get(node.ref)?.descriptor.outputs ?? []).map((output) => {
      const keyLabel = localize(output.label, lang()).text;
      return {
        path: `${id}.${output.key}`,
        node: id,
        keyLabel,
        label: t('builder.mapping.chip', { node: nodeName(id), key: keyLabel }),
        type: output.type,
      };
    });
  }

  /** A reference path as data, or `undefined` when it points nowhere. */
  function describe(path: string): DataKey | undefined {
    const dot = path.indexOf('.');
    if (dot < 0) return undefined;
    return outputsOf(path.slice(0, dot)).find((key) => key.path === path);
  }

  /** What a node may use: the outputs of the nodes before it on its branch, by node. */
  function before(nodeId: string): { id: string; name: string; keys: DataKey[] }[] {
    return earlierNodes(store.graph, nodeId)
      .map((id) => ({ id, name: nodeName(id), keys: outputsOf(id) }))
      .filter((group) => group.keys.length);
  }

  return { nodeName, describe, before };
}
