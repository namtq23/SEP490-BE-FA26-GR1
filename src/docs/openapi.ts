import { OpenAPIRegistry, OpenApiGeneratorV3 } from '@asteasolutions/zod-to-openapi';

export interface DocTag {
  name: string;
  description?: string;
}

export function createRegistry(): OpenAPIRegistry {
  const registry = new OpenAPIRegistry();
  registry.registerComponent('securitySchemes', 'bearerAuth', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
  });
  return registry;
}

export function buildOpenApiDocument(registry: OpenAPIRegistry, tags: DocTag[] = []) {
  const generator = new OpenApiGeneratorV3(registry.definitions);
  return generator.generateDocument({
    openapi: '3.0.0',
    info: {
      title: 'BBK Travel ERP API',
      version: '1.0.0',
      description: 'Backend API cho hệ thống báo giá tour BBK Travel ERP',
    },
    tags,
  });
}
