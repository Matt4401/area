import type { InjectionKey } from 'vue';
import type { Slot } from './graph';

/** What the canvas pieces (cards, add buttons, wires) ask the Builder page to do. */
export interface BuilderActions {
  /** Opens the step chooser for a slot, or the trigger chooser with `null`. */
  insert(slot: Slot | null): void;
  remove(nodeId: string): void;
  /** Opens the parameter panel of a node. */
  select(nodeId: string): void;
  /** Opens the chooser to replace the Action or REAction of a node. */
  change(nodeId: string): void;
  /** Accessible name of a node, e.g. "Send a message (Discord)". */
  nameOf(nodeId: string): string;
}

export const BUILDER: InjectionKey<BuilderActions> = Symbol('builder');
