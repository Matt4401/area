import { healthCheckResponse, healthResponse } from '@area/contracts';
import { createZodDto } from 'nestjs-zod';

// The Zod schemas stay in @area/contracts; the classes only let Swagger see them.
export class HealthResponseDto extends createZodDto(healthResponse) {}
export class HealthCheckResponseDto extends createZodDto(healthCheckResponse) {}
