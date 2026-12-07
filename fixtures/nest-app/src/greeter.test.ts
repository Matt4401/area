import 'reflect-metadata';
import { expect, test } from 'vitest';
import { Greeter, Names } from './greeter.ts';

// Proves the nest preset: SWC must emit the constructor metadata Nest DI reads.
test('decorator metadata is emitted', () => {
  expect(Reflect.getMetadata('design:paramtypes', Greeter)).toEqual([Names]);
});
