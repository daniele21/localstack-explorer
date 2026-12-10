CREATE TABLE public.job_title (
 id integer PRIMARY KEY, name text NOT NULL, customer_id text,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 confirmed_at timestamptz, deleted_at timestamptz
);
CREATE TABLE public.organizational_unit (
 id integer PRIMARY KEY, name text NOT NULL, parent_id integer REFERENCES public.organizational_unit,
 category_id integer NOT NULL DEFAULT 1, is_core_business boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.organizational_unit_job_title (
 unit_id integer REFERENCES public.organizational_unit,
 job_title_id integer REFERENCES public.job_title,
 PRIMARY KEY(unit_id,job_title_id)
);
INSERT INTO public.job_title(id,name,confirmed_at) VALUES (1, :'role_name',now());
INSERT INTO public.job_title(id,name,deleted_at) VALUES (2,'Archived role',now());
INSERT INTO public.organizational_unit(id,name,parent_id) VALUES (1,'Engineering',NULL),(2,'Data & AI',1);
INSERT INTO public.organizational_unit_job_title(unit_id,job_title_id) VALUES (2,1),(2,2);
GRANT USAGE ON SCHEMA public TO explorer_reader;
GRANT SELECT ON public.job_title,public.organizational_unit,public.organizational_unit_job_title TO explorer_reader;
