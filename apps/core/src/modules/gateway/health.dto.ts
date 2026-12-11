import { healthResponse } from '@area/contracts';
import { createZodDto } from 'nestjs-zod';

// The Zod schema stays in @area/contracts; the class only lets Swagger see it.
export class HealthResponseDto extends createZodDto(healthResponse) {}
