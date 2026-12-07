import { Injectable } from '@nestjs/common';

@Injectable()
export class Names {
  get() {
    return 'area';
  }
}

@Injectable()
export class Greeter {
  constructor(readonly names: Names) {}
}
