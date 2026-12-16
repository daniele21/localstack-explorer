// SQL builders for the explicitly configured local Skill Engine profile only.
export const SKILL_ENGINE_PROFILE = "skill-engine-local";
export const SKILL_ENGINE_DATABASE = "talentware_skill_engine_local";
export const SKILL_PAGE_SIZE = 20;
export const SKILL_MAX_PAGE = 10000;
export const SKILL_DETAIL_CHARS = 200000;

type Column = {name:string; type:string};
export type SkillTable = {schema:string; name:string; columns:Column[]; primaryKey:string[]};
const identifierPattern = /^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/;
function identifier(value:string) {
 if(!identifierPattern.test(value))throw Error("Unsupported table or column identifier");
 return '"'+value+'"';
}
const userTables = `c.relkind IN ('r','p') AND NOT c.relispartition
 AND n.nspname NOT LIKE 'pg_%' AND n.nspname <> 'information_schema'
 AND n.nspname ~ '^[a-zA-Z_][a-zA-Z0-9_]{0,62}$'
 AND c.relname ~ '^[a-zA-Z_][a-zA-Z0-9_]{0,62}$'
 AND has_schema_privilege(n.oid,'USAGE') AND has_table_privilege(c.oid,'SELECT')`;
export const skillCatalogSQL = `SELECT json_build_object('database',current_database(),
 'readOnly',current_setting('transaction_read_only')='on',
 'tables',coalesce(json_agg(t ORDER BY t.schema,t.name),'[]'::json))
 FROM (SELECT n.nspname AS schema,c.relname AS name,
 (SELECT coalesce(json_agg(json_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod)) ORDER BY a.attnum),'[]'::json)
 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS columns,
 (SELECT coalesce(json_agg(a.attname ORDER BY k.ordinality),'[]'::json)
 FROM pg_index i CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY AS k(attnum,ordinality)
 JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.attnum
 WHERE i.indrelid=c.oid AND i.indisprimary AND k.ordinality<=i.indnkeyatts) AS "primaryKey"
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE ${userTables}) t`;
export function findSkillTable(tables:SkillTable[],schema:string,name:string) {
 identifier(schema);identifier(name);
 const table=tables.find(t=>t.schema===schema&&t.name===name);
 if(!table)throw Error("Table is not available in the local Skill Engine catalog");
 return table;
}
function offset(page:string){
 if(!/^\d+$/.test(page)||!Number.isSafeInteger(Number(page))||Number(page)>SKILL_MAX_PAGE)throw Error("Invalid page");
 return Number(page)*SKILL_PAGE_SIZE;
}
const preferred=["id","run_id","generation_run_id","parent_run_id","status","state","workflow","workflow_type","stage","step","name","title","created_at","started_at","updated_at","completed_at","cost","total_cost","bucket","key","s3_key"];
export function skillPreviewColumns(table:SkillTable){
 const columns=table.columns.filter(c=>identifierPattern.test(c.name)&&! /^(jsonb?|bytea|vector)(\b|\[)/i.test(c.type));
 const rank=(name:string)=>{const index=preferred.indexOf(name);return index<0?preferred.length:index;};
 return columns.sort((a,b)=>rank(a.name)-rank(b.name)).slice(0,8).map(c=>c.name);
}
function fromOrder(table:SkillTable){
 const relation=identifier(table.schema)+"."+identifier(table.name);
 const timestamp=table.columns.find(c=>["created_at","started_at","updated_at"].includes(c.name)&& /^timestamp/.test(c.type));
 const order=[...(timestamp?["t."+identifier(timestamp.name)+" DESC NULLS LAST"]:[]),...table.primaryKey.map(k=>"t."+identifier(k))];
 // Physical tie-breakers for tables without a primary key (including partitions).
 if(!table.primaryKey.length)order.push("t.tableoid","t.ctid");
 return `FROM ${relation} t ORDER BY ${order.join(",")}`;
}
export function skillPageSQL(table:SkillTable,page:string){
 const projection=skillPreviewColumns(table).map(c=>`left(t.${identifier(c)}::text,180)`).join(",");
 return `SELECT json_build_object('rows',coalesce(json_agg(x),'[]'::json)) FROM
 (SELECT md5(row_to_json(t)::text) AS fingerprint,json_build_array(${projection}) AS cells
 ${fromOrder(table)} LIMIT ${SKILL_PAGE_SIZE+1} OFFSET ${offset(page)}) x`;
}
export function skillDetailSQL(table:SkillTable,page:string,index:string,fingerprint:string){
 if(!/^\d+$/.test(index)||Number(index)>=SKILL_PAGE_SIZE||! /^[a-f0-9]{32}$/.test(fingerprint))throw Error("Invalid record reference");
 const position=offset(page)+Number(index);
 // Check the fingerprint after selecting the current row. A concurrent change
 // must never silently show a different record at the same offset.
 return `SELECT json_build_object('record',(SELECT json_build_object('text',left(payload,${SKILL_DETAIL_CHARS}),
 'truncated',length(payload)>${SKILL_DETAIL_CHARS}) FROM
 (SELECT row_to_json(t)::text AS payload ${fromOrder(table)} LIMIT 1 OFFSET ${position}) t
 WHERE md5(payload)='${fingerprint}'))`;
}
