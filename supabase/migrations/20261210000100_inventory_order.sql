CREATE OR REPLACE FUNCTION public.get_items_page_v2(
  p_search TEXT DEFAULT NULL,
  p_category_id UUID DEFAULT NULL,
  p_status TEXT DEFAULT NULL,
  p_offset INTEGER DEFAULT 0,
  p_limit INTEGER DEFAULT 50,
  p_sort TEXT DEFAULT NULL,
  p_direction TEXT DEFAULT 'asc'
)
RETURNS TABLE (
  id UUID,
  barcode TEXT,
  name TEXT,
  model TEXT,
  category_id UUID,
  status TEXT,
  display_status TEXT,
  location TEXT,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  category_name TEXT,
  total_count BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION '未登录' USING ERRCODE = '42501';
  END IF;

  IF p_sort NOT IN ('barcode','name','model','category','status','location')
     OR p_direction IS NULL OR p_direction NOT IN ('asc','desc') THEN
    RAISE EXCEPTION '排序参数无效' USING ERRCODE = '22023';
  END IF;

  IF p_offset IS NULL OR p_limit IS NULL OR p_offset < 0 OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION '分页参数无效' USING ERRCODE = '22023';
  END IF;

  IF p_status IS NOT NULL
     AND p_status NOT IN ('in_stock', 'reserved', 'borrowed', 'overdue', 'maintenance', 'retired') THEN
    RAISE EXCEPTION '样机状态无效' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH reserved_ids AS (
    SELECT reserved_item.item_id
    FROM public.get_reserved_item_ids() AS reserved_item
  ),
  base_items AS (
    SELECT
      item.id,
      item.barcode,
      item.name,
      item.model,
      item.category_id,
      item.status AS item_status,
      CASE
        WHEN item.status = 'in_stock' AND reserved_item.item_id IS NOT NULL THEN 'reserved'
        ELSE item.status
      END AS item_display_status,
      item.location,
      item.created_at,
      item.updated_at,
      category.name AS item_category_name
    FROM public.items AS item
    LEFT JOIN reserved_ids AS reserved_item ON reserved_item.item_id = item.id
    LEFT JOIN public.categories AS category ON category.id = item.category_id
    WHERE (p_category_id IS NULL OR item.category_id = p_category_id)
      AND (
        NULLIF(BTRIM(p_search), '') IS NULL
        OR strpos(lower(item.name), lower(btrim(p_search))) > 0
        OR strpos(lower(item.model), lower(btrim(p_search))) > 0
        OR strpos(lower(item.barcode), lower(btrim(p_search))) > 0
        OR strpos(lower(item.serial_number), lower(btrim(p_search))) > 0
      )
  ),
  filtered_items AS (
    SELECT *
    FROM base_items
    WHERE p_status IS NULL OR item_display_status = p_status
  )
  SELECT
    filtered_item.id,
    filtered_item.barcode,
    filtered_item.name,
    filtered_item.model,
    filtered_item.category_id,
    filtered_item.item_status,
    filtered_item.item_display_status,
    filtered_item.location,
    filtered_item.created_at,
    filtered_item.updated_at,
    filtered_item.item_category_name,
    COUNT(*) OVER ()::BIGINT
  FROM filtered_items AS filtered_item
  ORDER BY
    CASE WHEN p_direction = 'asc' THEN CASE p_sort
      WHEN 'barcode' THEN filtered_item.barcode
      WHEN 'name' THEN filtered_item.name
      WHEN 'category' THEN filtered_item.item_category_name
      WHEN 'location' THEN filtered_item.location
      WHEN 'status' THEN filtered_item.item_display_status
      WHEN 'model' THEN filtered_item.model
    END END ASC NULLS LAST,
    CASE WHEN p_direction = 'desc' THEN CASE p_sort
      WHEN 'barcode' THEN filtered_item.barcode
      WHEN 'name' THEN filtered_item.name
      WHEN 'category' THEN filtered_item.item_category_name
      WHEN 'location' THEN filtered_item.location
      WHEN 'status' THEN filtered_item.item_display_status
      WHEN 'model' THEN filtered_item.model
    END END DESC NULLS LAST,
    filtered_item.created_at DESC, filtered_item.id DESC
  OFFSET p_offset
  LIMIT p_limit;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_items_page_v2(TEXT, UUID, TEXT, INTEGER, INTEGER, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_items_page_v2(TEXT, UUID, TEXT, INTEGER, INTEGER, TEXT, TEXT) TO authenticated;
