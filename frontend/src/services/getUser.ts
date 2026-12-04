import { supabase } from "../lib/supabase";
import { type UserRecord } from "../types/user";
// small, simple function that handles just getting the desired data
export async function getUserData(userId: string) {
  return supabase
    .from("users")
    .select("*")
    .eq("authid", userId)
    .single()
    .then(res => res.data as UserRecord);
}