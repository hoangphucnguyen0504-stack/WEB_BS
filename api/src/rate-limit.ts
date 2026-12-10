import { CanActivate, ExecutionContext, HttpException, Injectable, SetMetadata } from '@nestjs/common';
import { Request } from 'express';
const RULE='simple_rate_rule';
export const RateLimit=(limit:number,windowMs:number)=>SetMetadata(RULE,{limit,windowMs});
@Injectable()
export class RateLimitGuard implements CanActivate {
  private buckets=new Map<string,{count:number;expires:number}>();
  canActivate(context:ExecutionContext){const rule=Reflect.getMetadata(RULE,context.getHandler()) as {limit:number;windowMs:number}|undefined;if(!rule)return true;const req=context.switchToHttp().getRequest<Request>();const key=`${req.ip}:${req.route?.path??req.path}`;const now=Date.now();let bucket=this.buckets.get(key);if(!bucket||bucket.expires<=now){bucket={count:0,expires:now+rule.windowMs};this.buckets.set(key,bucket);}bucket.count++;if(this.buckets.size>10000){for(const [k,v] of this.buckets)if(v.expires<=now)this.buckets.delete(k);if(this.buckets.size>12000)this.buckets.clear();}if(bucket.count>rule.limit)throw new HttpException('Bạn thao tác quá nhanh. Vui lòng thử lại sau.',429);return true;}
}
