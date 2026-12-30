import {issue} from './handler.ts'
Deno.serve(req=>issue(req,key=>Deno.env.get(key)||''))
