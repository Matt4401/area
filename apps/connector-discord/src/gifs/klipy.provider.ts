import { ConfigService } from '@area/config';
import { GifSearch } from './klipy.ts';

/** The GIF search, with the optional `KLIPY_API_KEY`. */
export const gifSearchProvider = {
  provide: GifSearch,
  inject: [ConfigService],
  useFactory: (config: ConfigService) => new GifSearch(config.get<string>('KLIPY_API_KEY')),
};
