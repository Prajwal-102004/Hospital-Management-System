
const SUPABASE_URL = "https://tsfstcucdcxsstkqqnpj.supabase.co";
const SUPABASE_KEY = "sb_publishable_17f5Mv5duoDMOvyGOoRJQQ_bihx7PSg";

const { createClient } = supabase;

const db = createClient(SUPABASE_URL, SUPABASE_KEY);

console.log("Supabase connected successfully!");
