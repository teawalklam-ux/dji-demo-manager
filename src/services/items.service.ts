import { supabase } from '@/lib/supabase'
import type { Item, ItemCreateInput, ItemDisplayStatus, ItemFilters, PaginatedResponse } from '@/types'

type BorrowableItemStatusDetail = {
  item_id: string
  display_status: 'in_stock' | 'reserved' | 'borrowed'
  reserved_start_date: string | null
  reserved_end_date: string | null
  due_date: string | null
  serial_number_last4: string | null
}

type TransferableItemStatusDetail = {
  item_id: string
  source_borrow_record_id: string
  source_borrower_id: string
  source_borrower_name: string
  source_borrow_status: 'active' | 'overdue'
  due_date: string
}

type DashboardSummaryRow = {
  total: number
  in_stock: number
  reserved: number
  borrowed: number
  overdue: number
  maintenance: number
  retired: number
  monthly_requests: number
}

type ItemPageRow = {
  id: string
  barcode: string
  name: string
  model: string
  category_id: string
  status: Item['status']
  display_status: ItemDisplayStatus
  location: string | null
  created_at: string
  updated_at: string
  category_name: string | null
  total_count: number
}

export type InventorySort = 'barcode' | 'name' | 'model' | 'category' | 'status' | 'location'

type ItemPageFilters = ItemFilters & {
  sort?: InventorySort
  direction?: "asc" | "desc"
  display_status?: ItemDisplayStatus
  page?: number
  page_size?: number
}

export const itemsService = {
  async getPage(filters?: ItemPageFilters): Promise<PaginatedResponse<Item>> {
    const page = Math.max(filters?.page || 1, 1)
    const pageSize = Math.min(Math.max(filters?.page_size || 50, 1), 100)
    if (import.meta.env.DEV) {
      const { demoApi, isDemoSessionActive } = await import('@/lib/demo-mode')
      if (isDemoSessionActive()) {
        return demoApi.getItems({
          search: filters?.search,
          category_id: filters?.category_id,
          status: filters?.display_status || filters?.status,
          sort: filters?.sort,
          direction: filters?.direction,
          page,
          page_size: pageSize,
        })
      }
    }

    const { data, error } = await supabase.rpc('get_items_page_v2', {
      p_sort: filters?.sort ?? null,
      p_direction: filters?.direction ?? 'asc',
      p_search: filters?.search?.trim() || null,
      p_category_id: filters?.category_id || null,
      p_status: filters?.display_status || filters?.status || null,
      p_offset: (page - 1) * pageSize,
      p_limit: pageSize,
    })
    if (error) throw error

    const rows = (data || []) as ItemPageRow[]
    const items = rows.map((row): Item => ({
      id: row.id,
      barcode: row.barcode,
      name: row.name,
      model: row.model,
      serial_number: null,
      category_id: row.category_id,
      status: row.status,
      display_status: row.display_status,
      specs: {},
      purchase_date: null,
      purchase_price: null,
      notes: null,
      image_url: null,
      location: row.location,
      current_borrower_id: null,
      created_at: row.created_at,
      updated_at: row.updated_at,
      category: row.category_name
        ? {
            id: row.category_id,
            name: row.category_name,
            code: '',
            description: null,
            icon_name: null,
            sort_order: 0,
            is_active: true,
            created_at: '',
          }
        : undefined,
    }))

    return { data: items, count: rows[0]?.total_count || 0 }
  },

  async exportRows(filters: ItemPageFilters): Promise<Item[]> {
    const rows: Item[] = []
    let total: number | undefined
    for (let page = 1; ; page++) {
      const result = await itemsService.getPage({ ...filters, page, page_size: 100 })
      total ??= result.count
      if (total !== result.count || !result.data.length) throw new Error('清单已变化')
      let batch = result.data
      const demo = import.meta.env.DEV && (await import('@/lib/demo-mode')).isDemoSessionActive()
      if (!demo) {
        // Fetch only the extra Excel fields with the caller's RLS permissions.
        const { data, error } = await supabase.from('items')
          .select('id,serial_number,purchase_date,purchase_price,notes,current_borrower:profiles(display_name)')
          .in('id', batch.map(row => row.id))
        if (error) throw error
        const details = new Map((data as unknown as Partial<Item>[]).map(row => [row.id, row]))
        if (details.size !== batch.length) throw new Error('清单已变化')
        batch = batch.map(row => ({ ...row, ...details.get(row.id) }))
      }
      rows.push(...batch)
      if (rows.length >= total) break
    }
    if (rows.length !== total || new Set(rows.map(row => row.id)).size !== total) throw new Error('清单已变化')
    return rows
  },

  async getAll(filters?: ItemFilters): Promise<PaginatedResponse<Item>> {
    if (import.meta.env.DEV) {
      const { demoApi, isDemoSessionActive } = await import('@/lib/demo-mode')
      if (isDemoSessionActive()) {
        return demoApi.getItems({
          search: filters?.search,
          category_id: filters?.category_id,
          status: filters?.status,
          page: 1,
          page_size: 100,
        })
      }
    }

    let query = supabase
      .from('items')
      .select('*, category:categories(*), current_borrower:profiles(*)', { count: 'exact' })

    if (filters?.search) {
      const s = filters.search.replace(/%/g, '\\%').replace(/_/g, '\\_')
      query = query.or(`name.ilike.%${s}%,model.ilike.%${s}%,barcode.ilike.%${s}%,serial_number.ilike.%${s}%`)
    }
    if (filters?.category_id) {
      query = query.eq('category_id', filters.category_id)
    }
    if (filters?.status) {
      query = query.eq('status', filters.status)
    }

    query = query.order('created_at', { ascending: false })

    const { data, count, error } = await query
    if (error) throw error
    return { data: data || [], count: count || 0 }
  },

  async getById(id: string): Promise<Item | null> {
    if (import.meta.env.DEV) {
      const { demoApi, isDemoSessionActive } = await import('@/lib/demo-mode')
      if (isDemoSessionActive()) {
        return demoApi.getItem(id)
      }
    }

    const { data, error } = await supabase
      .from('items')
      .select('*, category:categories(*), current_borrower:profiles(*)')
      .eq('id', id)
      .single()
    if (error) throw error
    return data
  },

  async getByBarcode(barcode: string): Promise<Item | null> {
    if (import.meta.env.DEV) {
      const { demoApi, isDemoSessionActive } = await import('@/lib/demo-mode')
      if (isDemoSessionActive()) {
        const result = await demoApi.getItems({ search: barcode, page_size: 100 })
        return result.data.find((item) => item.barcode === barcode) || null
      }
    }

    const { data, error } = await supabase
      .from('items')
      .select('*, category:categories(*), current_borrower:profiles(*)')
      .eq('barcode', barcode)
      .single()
    if (error) throw error
    return data
  },

  async create(data: ItemCreateInput): Promise<Item> {
    if (import.meta.env.DEV) {
      const { isDemoSessionActive } = await import('@/lib/demo-mode')
      if (isDemoSessionActive()) {
        throw new Error('本地演示账号不允许新增样机')
      }
    }

    const { data: item, error } = await supabase
      .from('items')
      .insert(data)
      .select('*, category:categories(*)')
      .single()
    if (error) throw error

    // 记录库存变动
    await supabase.from('stock_movements').insert({
      item_id: item.id,
      movement_type: 'new_entry',
      operator_id: (await supabase.auth.getUser()).data.user?.id,
      notes: '新样机入库',
    })

    return item
  },

  async update(id: string, data: Partial<ItemCreateInput>): Promise<Item> {
    if (import.meta.env.DEV) {
      const { isDemoSessionActive } = await import('@/lib/demo-mode')
      if (isDemoSessionActive()) {
        throw new Error('本地演示账号不允许修改样机')
      }
    }

    const { data: item, error } = await supabase
      .from('items')
      .update(data)
      .eq('id', id)
      .select('*, category:categories(*)')
      .single()
    if (error) throw error
    return item
  },

  async delete(id: string): Promise<void> {
    if (import.meta.env.DEV) {
      const { isDemoSessionActive } = await import('@/lib/demo-mode')
      if (isDemoSessionActive()) {
        throw new Error('本地演示账号不允许删除样机')
      }
    }

    const { error } = await supabase.rpc('delete_unused_item', { p_item_id: id })
    if (error) throw error
  },

  async getInStockItems(): Promise<Item[]> {
    if (import.meta.env.DEV) {
      const { demoApi, isDemoSessionActive } = await import('@/lib/demo-mode')
      if (isDemoSessionActive()) {
        const result = await demoApi.getItems({ status: 'in_stock', page_size: 100 })
        return result.data
      }
    }

    const { data, error } = await supabase
      .from('items')
      .select('*, category:categories(*)')
      .eq('status', 'in_stock')
      .order('name')
    if (error) throw error
    return data || []
  },

  /** 可预约样机：在库或正常借出样机可选择无冲突日期；逾期、维修与退役样机不可申请。 */
  async getBorrowableItems(): Promise<Item[]> {
    if (import.meta.env.DEV) {
      const { demoApi, isDemoSessionActive } = await import('@/lib/demo-mode')
      if (isDemoSessionActive()) {
        const result = await demoApi.getItems({ borrowable: true, page_size: 100 })
        return result.data
      }
    }

    const [itemsResult, statusResult] = await Promise.all([
      supabase
        .from('items')
        .select(`
          id,
          barcode,
          name,
          model,
          category_id,
          status,
          specs,
          purchase_date,
          purchase_price,
          notes,
          image_url,
          location,
          current_borrower_id,
          created_at,
          updated_at,
          category:categories(*)
        `)
        .in('status', ['in_stock', 'borrowed'])
        .order('name'),
      supabase.rpc('get_borrowable_item_status_details'),
    ])
    if (itemsResult.error) throw itemsResult.error
    if (statusResult.error) throw statusResult.error

    const statusByItemId = new Map<string, BorrowableItemStatusDetail>(
      (statusResult.data || []).map((detail: BorrowableItemStatusDetail) => [detail.item_id, detail])
    )

    const borrowableItems = (itemsResult.data || []) as unknown as Array<Omit<Item, 'serial_number'>>

    return borrowableItems.map((item) => {
      const detail = statusByItemId.get(item.id)
      return {
        ...item,
        serial_number: null,
        serial_number_last4: detail?.serial_number_last4 || null,
        availability_status: detail?.display_status || (item.status === 'in_stock' ? 'in_stock' : 'borrowed'),
        reservation_start_date: detail?.reserved_start_date || null,
        reservation_end_date: detail?.reserved_end_date || null,
        current_due_date: detail?.due_date || null,
      }
    })
  },

  /** 可转借样机：仅返回其他活跃用户当前正常借出或逾期未还的设备。 */
  async getTransferableItems(): Promise<Item[]> {
    if (import.meta.env.DEV) {
      const { isDemoSessionActive } = await import('@/lib/demo-mode')
      if (isDemoSessionActive()) return []
    }

    const { data: detailRows, error: detailError } = await supabase.rpc(
      'get_transferable_item_status_details',
    )
    if (detailError) throw detailError

    const details = (detailRows || []) as TransferableItemStatusDetail[]
    if (details.length === 0) return []

    const { data: itemRows, error: itemError } = await supabase
      .from('items')
      .select('*, category:categories(*), current_borrower:profiles(*)')
      .in('id', details.map((detail) => detail.item_id))
      .order('name')
    if (itemError) throw itemError

    const detailByItemId = new Map(details.map((detail) => [detail.item_id, detail]))

    return ((itemRows || []) as Item[]).map((item) => {
      const detail = detailByItemId.get(item.id)!
      return {
        ...item,
        availability_status: 'borrowed',
        current_due_date: detail.due_date,
        source_borrow_record_id: detail.source_borrow_record_id,
        source_borrower_id: detail.source_borrower_id,
        source_borrower_name: detail.source_borrower_name,
        source_borrow_status: detail.source_borrow_status,
      }
    })
  },

  /** 获取借出日期尚未到、且已审批预约的在库样机。 */
  async getReservedItemIds(): Promise<Set<string>> {
    if (import.meta.env.DEV) {
      const { demoApi, isDemoSessionActive } = await import('@/lib/demo-mode')
      if (isDemoSessionActive()) {
        return new Set(await demoApi.getReservedItemIds())
      }
    }

    const { data, error } = await supabase.rpc('get_reserved_item_ids')
    if (error) throw error
    return new Set((data || []).map((row: { item_id: string }) => row.item_id))
  },

  async getStats() {
    if (import.meta.env.DEV) {
      const { demoApi, isDemoSessionActive } = await import('@/lib/demo-mode')
      if (isDemoSessionActive()) {
        return demoApi.getDashboardSummary()
      }
    }

    const { data, error } = await supabase.rpc('get_dashboard_summary')
    if (error) throw error

    const summary = ((data || []) as DashboardSummaryRow[])[0]
    return {
      total: summary?.total || 0,
      inStock: summary?.in_stock || 0,
      reserved: summary?.reserved || 0,
      borrowed: summary?.borrowed || 0,
      overdue: summary?.overdue || 0,
      maintenance: summary?.maintenance || 0,
      retired: summary?.retired || 0,
      monthlyRequests: summary?.monthly_requests || 0,
    }
  },
}
