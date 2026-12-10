import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';
import { createHash } from 'node:crypto';
@Injectable()
export class RedisService implements OnModuleInit,OnModuleDestroy {
  private client?:Redis;
  async onModuleInit(){const url=process.env.REDIS_URL;if(!url)return;const redis=new Redis(url,{lazyConnect:true,enableOfflineQueue:false,maxRetriesPerRequest:1,connectTimeout:3000});try{await redis.connect();await redis.ping();this.client=redis;}catch{redis.disconnect();}}
  async onModuleDestroy(){if(this.client)await this.client.quit();}
  async key(scope:string,query:unknown){const version=this.client?await this.client.get('catalog:version')??'0':'no-redis';const hash=createHash('sha256').update(JSON.stringify(query)).digest('hex');return `cache:${scope}:${version}:${hash}`;}
  async get<T>(key:string):Promise<T|undefined>{if(!this.client)return;const value=await this.client.get(key);if(!value)return;try{return JSON.parse(value) as T;}catch{await this.client.del(key);return;}}
  async set(key:string,value:unknown,ttlSeconds:number){if(this.client)await this.client.set(key,JSON.stringify(value),'EX',ttlSeconds);}
  async invalidateCatalog(){if(this.client)await this.client.incr('catalog:version');}
  async health(){if(!this.client)return 'disabled';return (await this.client.ping())==='PONG'?'ok':'error';}
}
