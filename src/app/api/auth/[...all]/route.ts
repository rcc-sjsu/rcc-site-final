import { getOfficerAuth } from '@/lib/officers/auth';
import { createOfficerAuthRoute } from '@/lib/officers/auth-route';

const handler = createOfficerAuthRoute(() => getOfficerAuth().handler);

export { handler as GET, handler as POST };
