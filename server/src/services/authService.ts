import { supabase } from "../utils/supabaseClient";

export async function signup(email: string, password: string) {
    return supabase.auth.signUp({ email, password });
}

export async function login(email: string, password: string) {
    return supabase.auth.signInWithPassword({ email, password });
}
