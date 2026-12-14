// The workflow graph (#104) as a request body: `z.json()` params must come out valid (#197).
import 'reflect-metadata';
import { workflowGraph } from '@area/contracts';
import { Body, Controller, Module, Post } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import { Ajv } from 'ajv';
import { cleanupOpenApiDoc, createZodDto } from 'nestjs-zod';
import { expect, test } from 'vitest';
import { fixNullableUnions } from './nullable-json.ts';

class GraphDto extends createZodDto(workflowGraph) {}

@Controller('graph')
class GraphController {
  @Post() save(@Body() body: GraphDto) {
    return body;
  }
}

@Module({ controllers: [GraphController] })
class GraphModule {}

const graph = (kind: string) => ({
  nextNodeId: 2,
  nodes: {
    trigger: { kind, ref: 'a.b', params: { x: [1, { y: null }] }, next: 'node_1' },
    node_1: {
      kind: 'condition',
      ref: null,
      params: { join: 'OR', rules: [{ key: 'trigger.x', operator: 'not_null' }] },
      then: null,
      else: null,
    },
  },
});

test('the graph body schema has no nullable without type and still validates', async () => {
  const app = await NestFactory.create(GraphModule, new FastifyAdapter(), { logger: false });
  const document = fixNullableUnions(
    cleanupOpenApiDoc(
      SwaggerModule.createDocument(
        app,
        new DocumentBuilder().setTitle('t').setVersion('0').build(),
      ),
    ),
  );
  await app.close();

  expect(JSON.stringify(document)).not.toContain('"nullable":true,"anyOf"');
  const schemas = (document as OpenAPIObject).components?.schemas ?? {};
  for (const schema of Object.values(schemas)) {
    expect('nullable' in schema && !('type' in schema)).toBe(false);
  }

  const validate = new Ajv({ strict: false }).compile({
    $ref: '#/components/schemas/GraphDto',
    components: document.components,
  });
  expect(validate(graph('trigger'))).toBe(true);
  expect(validate(graph('loop'))).toBe(false);
});
