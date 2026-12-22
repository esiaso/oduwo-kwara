import { Global, Module } from '@nestjs/common';
import { FamilyService } from './family.service.js';
import { LinksService } from './links.service.js';

@Global()
@Module({ providers: [FamilyService, LinksService], exports: [FamilyService, LinksService] })
export class FamilyModule {}
