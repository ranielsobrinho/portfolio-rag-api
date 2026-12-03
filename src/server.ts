import Fastify from "fastify";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY;
const adminUserId = process.env.SUPABASE_ADMIN_USER_ID;

if (!supabaseKey || !supabaseUrl || !adminUserId) {
  throw new Error(
    "Configure SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY e SUPABASE_ADMIN_USER_ID",
  );
}

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false,
  },
});

const app = Fastify({
  logger: true,
});

app.get("/health", async () => ({ status: "ok" }));

app.get("/admin", async (request, reply) => {
  const token = request.headers.authorization?.match(/^Bearer (.+)$/)?.[1];

  if (!token) {
    return reply.code(401).send({ error: "Unauthorized" });
  }

  const { data, error } = await supabase.auth.getUser(token);

  if (error || !data.user) {
    return reply.code(401).send({ error: "Unauthorized" });
  }

  if (data.user.id !== adminUserId) {
    return reply.code(403).send({ error: "Forbidden" });
  }

  return { authenticated: true };
});

await app.listen({ port: 4000 });
