BEGIN;

ALTER TABLE public.cart
ADD COLUMN IF NOT EXISTS title text;

ALTER TABLE public.cart
ADD CONSTRAINT cart_title_check
CHECK (
    title IS NULL
    OR (
        char_length(title) BETWEEN 1 AND 100
        AND char_length(btrim(title)) > 0
    )
);

NOTIFY pgrst, 'reload schema';

COMMIT;