import { requireUser } from '@/lib/auth';
import { atLeast } from '@/lib/rbac';
import OperationsClient from './operations-client';
export default async function OperationsPage(){
 const user=await requireUser();
 return <OperationsClient canBrief={atLeast(user.role,'manager')} />;
}
