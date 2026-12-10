import { Controller, Get, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from './prisma';
import { RedisService } from './redis';
@Injectable() export class HealthService { constructor(private db:PrismaService,private redis:RedisService){} async check(){try{await this.db.$queryRaw`SELECT 1`;const redis=await this.redis.health();return {status:'ok',database:'ok',redis,time:new Date().toISOString()};}catch{throw new ServiceUnavailableException({status:'error',database:'unavailable'});}} }
@Controller('health') export class HealthController { constructor(private service:HealthService){} @Get() check(){return this.service.check();} }
