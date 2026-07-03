import dotenv from "dotenv";
import path from "path";
import { createClient } from "@supabase/supabase-js";

dotenv.config({ path: path.resolve(process.cwd(), ".env") });

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error("SUPABASE_URL y SUPABASE_ANON_KEY deben estar definidos en el entorno.");
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey);
