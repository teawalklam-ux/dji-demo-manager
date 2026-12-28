import { lazy, Suspense, useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { itemsService, type InventorySort as SortField } from '@/services/items.service'
import { categoriesService } from '@/services/categories.service'
import { useAuth } from '@/contexts/auth-context'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Spinner } from '@/components/ui/spinner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SlideActionLink } from '@/components/ui/slide-action-link'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Checkbox } from '@/components/ui/checkbox'
import { ITEM_STATUS_MAP } from '@/lib/constants'
import { Plus, Download, ScanLine, Search, Printer, Upload, ArrowUpDown } from 'lucide-react'
import type { Item, Category, ItemDisplayStatus } from '@/types'
import './items-list.css'

type SortOrder = 'asc' | 'desc'

const PAGE_SIZE = 50
const BatchBarcodePrint = lazy(() => import('@/components/barcode/barcode-print').then(module => ({ default: module.BatchBarcodePrint })))
const BarcodeScanner = lazy(() => import('@/components/barcode/barcode-scanner').then(module => ({ default: module.BarcodeScanner })))
const BatchImport = lazy(() => import('@/components/import/batch-import').then(module => ({ default: module.BatchImport })))

export function ItemsList() {
  const { isAdmin } = useAuth()
  const [loading, setLoading] = useState(true)
  const [items, setItems] = useState<Item[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const [page, setPage] = useState(1)
  const [categories, setCategories] = useState<Category[]>([])
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const debounceTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [categoryFilter, setCategoryFilter] = useState<string>('')
  const [statusFilter, setStatusFilter] = useState<string>('')
  const [scanDialogOpen, setScanDialogOpen] = useState(false)

  // 批量打印相关状态
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [batchPrintOpen, setBatchPrintOpen] = useState(false)

  // 批量导入相关状态
  const [batchImportOpen, setBatchImportOpen] = useState(false)

  // 排序状态
  const [sortField, setSortField] = useState<SortField | null>(null)
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc')

  const [failed, setFailed] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportFailed, setExportFailed] = useState(false)
  const request = useRef(0)
  const filters = useMemo(() => ({
    search: debouncedSearch.trim() || undefined,
    category_id: categoryFilter || undefined,
    display_status: statusFilter ? statusFilter as ItemDisplayStatus : undefined,
    sort: sortField ?? undefined,
    direction: sortOrder,
  }), [debouncedSearch, categoryFilter, statusFilter, sortField, sortOrder])
  const loadItems = useCallback(async () => {
    const id = ++request.current
    setLoading(true)
    setFailed(false)
    setSelectedIds(new Set())
    try {
      const result = await itemsService.getPage({ ...filters, page, page_size: PAGE_SIZE })
      if (request.current !== id) return
      if (!result.data.length && page > 1) {
        setPage(1)
        return
      }
      setItems(result.data)
      setTotalCount(result.count)
    } catch {
      if (request.current === id) {
        setItems([])
        setFailed(true)
      }
    } finally {
      if (request.current === id) setLoading(false)
    }
  }, [filters, page])

  useEffect(() => {
    loadCategories()
  }, [])

  // 搜索防抖：300ms 无输入后才触发查询
  useEffect(() => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current)
    debounceTimer.current = setTimeout(() => {
      setPage(1)
      setDebouncedSearch(search)
    }, 300)
    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current)
    }
  }, [search])

  useEffect(() => {
    loadItems()
    return () => { request.current++ }
  }, [loadItems])

  async function loadCategories() {
    try {
      const data = await categoriesService.getAll()
      setCategories(data)
    } catch (error) {
      console.error('加载分类失败:', error)
    }
  }

  async function handleExport() {
    try {
      setExporting(true)
      setExportFailed(false)
      const [rows, { exportService }] = await Promise.all([
        itemsService.exportRows(filters), import('@/services/export.service'),
      ])
      exportService.exportItemsToExcel(rows)
    } catch {
      setExportFailed(true)
    } finally {
      setExporting(false)
    }
  }

  // 勾选操作
  function toggleSelect(id: string) {
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleSelectAll() {
    if (selectedIds.size === items.length) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(items.map(i => i.id)))
    }
  }

  // 排序逻辑
  function handleSort(field: SortField) {
    setPage(1)
    if (sortField === field) {
      // 同一列: asc → desc → 取消
      if (sortOrder === 'asc') {
        setSortOrder('desc')
      } else {
        setSortField(null)
        setSortOrder('asc')
      }
    } else {
      setSortField(field)
      setSortOrder('asc')
    }
  }

  const listMotionKey = useMemo(() => [
    page,
    debouncedSearch,
    categoryFilter,
    statusFilter,
    sortField ?? 'source',
    sortOrder,
    items.map(item => item.id).join(','),
  ].join(':'), [categoryFilter, debouncedSearch, page, sortField, sortOrder, items, statusFilter])

  function openBatchPrint() {
    if (selectedIds.size === 0) return
    setBatchPrintOpen(true)
  }

  // 可排序表头渲染
  function sortIndicator(field: SortField) {
    if (sortField !== field) {
      return <ArrowUpDown className="items-sort-trigger__icon" aria-hidden="true" />
    }
    return (
      <span className={`items-sort-trigger__direction ${sortOrder === 'asc' ? 'is-ascending' : 'is-descending'}`} aria-hidden="true">
        {sortOrder === 'asc' ? '↑' : '↓'}
      </span>
    )
  }

  function sortableHeader(field: SortField, label: string) {
    const ariaSort = sortField === field
      ? sortOrder === 'asc' ? 'ascending' : 'descending'
      : 'none'

    return (
      <TableHead aria-sort={ariaSort}>
        <button
          type="button"
          className="items-sort-trigger"
          onClick={() => handleSort(field)}
          aria-label={`${label}，${sortField === field ? sortOrder === 'asc' ? '当前升序，点击切换为降序' : '当前降序，点击取消排序' : '点击按升序排列'}`}
        >
          <span>{label}</span>
          {sortIndicator(field)}
        </button>
      </TableHead>
    )
  }

  return (
    <div className="hm-page items-page space-y-8">
      <div className="items-page__heading flex flex-col justify-between gap-4 border-b pb-5 sm:flex-row sm:items-center">
        <h1 className="hm-page-title">样机管理</h1>
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <Link to="/items/new">
              <Button size="sm" className="sm:size-default">
                <Plus className="size-4" />
                <span className="hidden sm:inline ml-1">新增样机</span>
                <span className="sr-only sm:hidden">新增</span>
              </Button>
            </Link>
          )}
          {isAdmin && (
            <Button
              variant="outline"
              size="sm"
              className="sm:size-default"
              onClick={() => setBatchImportOpen(true)}
            >
              <Upload className="size-4" />
              <span className="hidden sm:inline ml-1">批量导入</span>
              <span className="sr-only sm:hidden">导入</span>
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            className="sm:size-default"
            onClick={openBatchPrint}
            disabled={selectedIds.size === 0}
          >
            <Printer className="size-4" />
            <span className="hidden sm:inline ml-1">
              批量打印{selectedIds.size > 0 && ` (${selectedIds.size})`}
            </span>
            <span className="sr-only sm:hidden">打印</span>
          </Button>
          <Button variant="outline" size="sm" className="sm:size-default" disabled={loading || failed || exporting || !totalCount || search !== debouncedSearch} onClick={handleExport}>
            <Download className="size-4" />
            <span className="hidden sm:inline ml-1">导出</span>
            <span className="sr-only sm:hidden">导出</span>
          </Button>
          <Button variant="outline" size="sm" className="sm:size-default" onClick={() => setScanDialogOpen(true)}>
            <ScanLine className="size-4" />
            <span className="hidden sm:inline ml-1">扫码</span>
            <span className="sr-only sm:hidden">扫码</span>
          </Button>
        </div>
      </div>

      {/* 搜索与筛选 */}
      <Card className="items-tool-card overflow-visible border-0 bg-transparent shadow-none">
        <CardContent className="hm-tool-rail px-0 py-4 sm:px-0 sm:pb-4">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1 min-w-0">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label="搜索样机" placeholder="搜索名称、型号、条码或序列号"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 w-full"
              />
            </div>
            <div className="grid shrink-0 grid-cols-[minmax(0,9rem)_minmax(0,8rem)] gap-2 sm:flex">
              <Select value={categoryFilter} onValueChange={(value) => {
                setPage(1)
                setCategoryFilter(value === 'all' ? '' : value)
              }}>
                <SelectTrigger className="w-full sm:w-[160px]">
                  <SelectValue placeholder="全部分类" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部分类</SelectItem>
                  {categories.map(cat => (
                    <SelectItem key={cat.id} value={cat.id}>{cat.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={statusFilter} onValueChange={(value) => {
                setPage(1)
                setStatusFilter(value === 'all' ? '' : value)
              }}>
                <SelectTrigger className="w-full sm:w-[130px]">
                  <SelectValue placeholder="全部状态" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部状态</SelectItem>
                  {(Object.entries(ITEM_STATUS_MAP) as [ItemDisplayStatus, { label: string }][]).map(([key, val]) => (
                    <SelectItem key={key} value={key}>{val.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {exportFailed && <p role="alert">导出失败，请刷新清单后重试。</p>}
      <Card className="hm-data-surface items-data-surface" aria-busy={loading}>
        <CardHeader className="border-b">
          <CardTitle className="items-result-title text-base tabular-nums" aria-live="polite">
            <span>样机列表</span>
            {!loading && !failed && <span className="items-result-title__count">{totalCount} 条</span>}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0 sm:p-0">
          {loading ? (
            <div className="flex items-center justify-center py-8">
              <Spinner className="size-6" />
            </div>
          ) : failed ? (
            <div role="alert" className="flex items-center justify-center gap-4 py-8">
              样机加载失败
              <Button variant="outline" onClick={loadItems}>重试</Button>
            </div>
          ) : items.length === 0 ? (
            <p className="text-center text-muted-foreground py-8">{filters.search || categoryFilter || statusFilter ? '没有符合条件的样机' : '暂无样机数据'}</p>
          ) : (
            <>
              {/* 桌面端表格 */}
              <div className="hidden sm:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10">
                        <Checkbox
                          checked={items.length > 0 && selectedIds.size === items.length}
                          onCheckedChange={toggleSelectAll}
                        />
                      </TableHead>
                      {sortableHeader('barcode', '条码')}
                      {sortableHeader('name', '名称')}
                      {sortableHeader('model', '型号')}
                      {sortableHeader('category', '分类')}
                      {sortableHeader('status', '状态')}
                      {sortableHeader('location', '存放位置')}
                      <TableHead>操作</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody key={`desktop:${listMotionKey}`}>
                    {items.map(item => (
                      <TableRow
                        key={item.id}
                        className={`items-record ${selectedIds.has(item.id) ? 'is-selected' : ''}`}
                        data-state={selectedIds.has(item.id) ? 'selected' : undefined}
                      >
                        <TableCell>
                          <Checkbox
                            checked={selectedIds.has(item.id)}
                            onCheckedChange={() => toggleSelect(item.id)}
                          />
                        </TableCell>
                        <TableCell className="font-mono text-sm">{item.barcode}</TableCell>
                        <TableCell className="font-medium">{item.name}</TableCell>
                        <TableCell>{item.model}</TableCell>
                        <TableCell>{item.category?.name || '-'}</TableCell>
                        <TableCell>
                          <Badge className={ITEM_STATUS_MAP[item.display_status || item.status]?.color}>
                            {ITEM_STATUS_MAP[item.display_status || item.status]?.label || item.display_status || item.status}
                          </Badge>
                        </TableCell>
                        <TableCell>{item.location || '-'}</TableCell>
                        <TableCell>
                          <SlideActionLink to={`/items/${item.id}`}>查看</SlideActionLink>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* 移动端卡片 */}
              <div key={`mobile:${listMotionKey}`} className="items-mobile-list space-y-3 p-3 sm:hidden">
                {items.map(item => (
                  <div
                    key={item.id}
                    className={`items-mobile-record rounded-[var(--radius-input)] border p-3 ${selectedIds.has(item.id) ? 'is-selected border-primary bg-accent/60' : 'bg-card'}`}
                    onClick={() => toggleSelect(item.id)}
                  >
                    <div className="flex items-start gap-3">
                      <div className="pt-0.5">
                        <Checkbox
                          checked={selectedIds.has(item.id)}
                          onCheckedChange={() => toggleSelect(item.id)}
                          onClick={(e) => e.stopPropagation()}
                        />
                      </div>
                      <div className="flex-1 min-w-0 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="font-medium text-sm truncate">{item.name}</h3>
                          <Badge className={`${ITEM_STATUS_MAP[item.display_status || item.status]?.color} shrink-0 text-xs`}>
                            {ITEM_STATUS_MAP[item.display_status || item.status]?.label || item.display_status || item.status}
                          </Badge>
                        </div>
                        <div className="text-xs text-muted-foreground font-mono">{item.barcode}</div>
                        <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-xs">
                          <div><span className="text-muted-foreground">型号:</span> {item.model || '-'}</div>
                          <div><span className="text-muted-foreground">分类:</span> {item.category?.name || '-'}</div>
                          <div className="col-span-2"><span className="text-muted-foreground">位置:</span> {item.location || '-'}</div>
                        </div>
                      </div>
                      <div className="shrink-0">
                        <SlideActionLink to={`/items/${item.id}`} onClick={(e) => e.stopPropagation()} className="h-9 px-2 text-xs">查看</SlideActionLink>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {totalCount > PAGE_SIZE && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t px-3 py-4 sm:px-5">
                  <p className="text-sm text-muted-foreground">
                    第 {page} / {Math.ceil(totalCount / PAGE_SIZE)} 页
                  </p>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page <= 1 || loading}
                      onClick={() => setPage(current => Math.max(current - 1, 1))}
                    >
                      上一页
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page >= Math.ceil(totalCount / PAGE_SIZE) || loading}
                      onClick={() => setPage(current => current + 1)}
                    >
                      下一页
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* 扫码对话框 */}
      {scanDialogOpen && (
        <Suspense fallback={null}>
          <BarcodeScanner
            open={scanDialogOpen}
            onOpenChange={setScanDialogOpen}
            mode="barcode"
            onScan={(code) => {
              setScanDialogOpen(false)
              setSearch(code)
            }}
          />
        </Suspense>
      )}

      {/* 批量打印弹窗 */}
      {batchPrintOpen && (
        <Suspense fallback={null}>
          <BatchBarcodePrint
            items={items}
            selectedIds={Array.from(selectedIds)}
            onClose={() => setBatchPrintOpen(false)}
          />
        </Suspense>
      )}

      {/* 批量导入弹窗 */}
      {batchImportOpen && (
        <Suspense fallback={null}>
          <BatchImport
            open={batchImportOpen}
            onOpenChange={setBatchImportOpen}
            categories={categories}
            onSuccess={loadItems}
          />
        </Suspense>
      )}
    </div>
  )
}
