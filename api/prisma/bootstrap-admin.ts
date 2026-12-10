import 'dotenv/config';
import * as argon2 from 'argon2';
import { PrismaClient } from '@prisma/client';

const db=new PrismaClient();
async function main(){
  const email=process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase(); const password=process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if(!email||!password||password.length<16) throw new Error('Set BOOTSTRAP_ADMIN_EMAIL and a unique BOOTSTRAP_ADMIN_PASSWORD of at least 16 characters');
  const role=await db.role.upsert({where:{slug:'super-admin'},update:{},create:{slug:'super-admin',name:'Super Admin'}});
  const permissions=['dashboard.read','plates.read','plates.create','plates.update','plates.delete','plates.import','plates.export','listings.read','listings.create','listings.update','listings.publish','listings.delete','categories.read','categories.create','categories.update','categories.delete','consultations.read','consultations.update','customers.read','customers.manage','posts.read','posts.create','posts.update','posts.publish','posts.delete','banners.read','banners.create','banners.update','banners.delete','transactions.read','transactions.create','transactions.update','roles.read','roles.manage','users.read','users.manage'];
  for(const key of permissions){const permission=await db.permission.upsert({where:{key},update:{},create:{key}});await db.rolePermission.upsert({where:{roleId_permissionId:{roleId:role.id,permissionId:permission.id}},update:{},create:{roleId:role.id,permissionId:permission.id}});}
  let user=await db.user.findUnique({where:{email}});
  if(!user){const passwordHash=await argon2.hash(password,{type:argon2.argon2id});user=await db.user.create({data:{email,fullName:'Super Admin',passwordHash}});}
  if(user.status!=='ACTIVE') throw new Error('Admin account is disabled; re-enable it through an authorized operator before bootstrapping');
  await db.userRole.upsert({where:{userId_roleId:{userId:user.id,roleId:role.id}},update:{},create:{userId:user.id,roleId:role.id}});
  console.log(`Super Admin role is ready for ${email}. Existing password was left unchanged.`);
}
main().catch((error)=>{console.error(error);process.exitCode=1;}).finally(()=>db.$disconnect());
