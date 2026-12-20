// Validate docs/openapi.json against the OpenAPI 3.1 specification.
import SwaggerParser from '@apidevtools/swagger-parser';
import { join } from 'node:path';
const file = join(import.meta.dirname, '..', '..', 'docs', 'openapi.json');
const api = await SwaggerParser.validate(file);
console.log(`Valid OpenAPI ${api.openapi}: ${Object.keys(api.paths).length} paths`);
