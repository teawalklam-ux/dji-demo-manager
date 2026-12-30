import type { Photo } from './photos.ts'
import type { Layout, Row } from './templates.ts'

const heading = (row:Row) => ['head','total','title'].includes(row.kind)
const fill = (row:Row) => row.kind==='head'?'E4EDF5':row.kind==='total'?'EFF4F8':'FFFFFF'
const bordered = (row:Row) => row.kind!=='title' && row.kind!=='text'

function fit(photo:Photo,maxWidth:number,maxHeight:number) {
  const scale=Math.min(maxWidth/photo.width,maxHeight/photo.height)
  return {width:Math.max(1,Math.round(photo.width*scale)),height:Math.max(1,Math.round(photo.height*scale))}
}

function columns(layout:Layout,row:Row) {
  let col=0
  return row.cells.map(cell=>{
    const start=col
    col+=cell.span??1
    return {cell,start,end:col,width:layout.widths.slice(start,col).reduce((a,b)=>a+b,0)}
  })
}

function wrap(text:string, limit:number, measure:(s:string)=>number) {
  return text.split('\n').flatMap(line=>{
    const result:string[]=[]
    let current=''
    for(const char of line) {
      if(current && measure(current+char)>limit) {
        result.push(current)
        current=''
      }
      current+=char
    }
    return [...result,current]
  })
}

// Excel limits row height to 409 points. Split long descriptions instead of clipping.
function paperRows(layout:Layout) {
  return layout.rows.flatMap(row=>{
    const parts=columns(layout,row).map(({cell,width})=>wrap(cell.text,width*1.05,s=>s.replace(/[\u0100-\uffff]/g,'xx').length))
    if (parts.every(part=>part.length<=15)) return [row]
    return Array.from({length:Math.ceil(Math.max(...parts.map(p=>p.length))/15)},(_,i)=>({
      ...row,cells:row.cells.map((c,j)=>({
        ...c,photo:i?undefined:c.photo,number:i?undefined:c.number,formula:i?undefined:c.formula,
        text:parts[j].slice(i*15,i*15+15).join('\n') || (row.kind==='spec' && j===0?'规格与配置（续）':''),
      }))
    }))
  })
}
export async function excel(layout:Layout) {
  const {default:ExcelJS}=await import('exceljs')
  const book=new ExcelJS.Workbook()
  const sheet=book.addWorksheet('单据',{views:[{showGridLines:false}],pageSetup:{
    paperSize:9,fitToPage:true,fitToWidth:1,fitToHeight:0,horizontalCentered:true,
    margins:{left:.35,right:.35,top:.45,bottom:.45,header:.15,footer:.15},
  }})
  layout.widths.forEach((width,i)=>{sheet.getColumn(i+1).width=width*1.32})
  const border={style:'thin' as const,color:{argb:'FF8794A1'}}
  const rows=paperRows(layout)
  const head=rows.findIndex(row=>row.kind==='head')
  if (head>=0 && layout.rows[3]?.kind==='head') sheet.pageSetup.printTitlesRow=(head+1)+':'+(head+1)
  const imageIds=new Map<string,number>()
  rows.forEach((row,index)=>{
    const r=index+1
    let height=row.kind==='title'?44:30
    for(const {cell,start,end,width} of columns(layout,row)) {
      if(end-start>1) sheet.mergeCells(r,start+1,r,end)
      const target=sheet.getCell(r,start+1)
      if (cell.formula) {
        const formula=cell.formula.replace(/([CDEF])(\d+)/g,(_,col,num)=>col+(row.kind==='total'?(+num===5?head+2:r-1):r))
        target.value={formula,result:cell.number}
      } else target.value=cell.number??cell.text
      if (cell.number!==undefined && cell.text.includes('.')) target.numFmt='#,##0.00'
      target.font={name:'微软雅黑',size:row.kind==='title'?17:10,bold:heading(row),color:{argb:'FF172839'}}
      target.alignment={vertical:'middle',horizontal:cell.left?'left':'center',wrapText:true}
      target.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF'+fill(row)}}
      if (bordered(row)) target.border={top:border,bottom:border,left:border,right:border}
      const count=wrap(cell.text,width*1.05,s=>s.replace(/[\u0100-\uffff]/g,'xx').length).length
      height=Math.max(height,count*20+12)
    }
    const photo=row.cells[0].photo
    if(photo) {
      height=Math.max(height,135)
      const target=sheet.getCell(r,1)
      target.alignment={horizontal:'center',vertical:'bottom'}
      const id=imageIds.get(photo.model)??book.addImage({base64:photo.image,extension:'jpeg'})
      imageIds.set(photo.model,id)
      const box=layout.widths.slice(0,row.cells[0].span).reduce((sum,w)=>sum+w*1.32*7,0)
      const ext=fit(photo,box-40,142)
      // ExcelJS stores native offsets in EMUs. Locate the anchor inside the merged A:B cell.
      const x=(box-ext.width)/2
      const first=layout.widths[0]*1.32*7
      const tl={col:0,row:index,nativeCol:x>=first?1:0,nativeRow:index,
        nativeColOff:Math.round((x>=first?x-first:x)*9525),nativeRowOff:Math.round((height*4/3-20-ext.height)*9525/2)}
      sheet.addImage(id,{tl,ext})
    }
    sheet.getRow(r).height=Math.min(height,409)
  })
  return new Blob([await book.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
}

export async function word(layout:Layout) {
  const {Document,Table,TableRow,TableCell,Paragraph,TextRun,ImageRun,WidthType,AlignmentType,VerticalAlign,BorderStyle,TableLayoutType,Packer}=await import('docx')
  const total=10200
  const table=new Table({
    width:{size:total,type:WidthType.DXA},layout:TableLayoutType.FIXED,
    columnWidths:layout.widths.map(w=>w*102),
    margins:{top:90,bottom:90,left:65,right:65},
    rows:paperRows(layout).map((row,index,rows)=>new TableRow({
      cantSplit:true,
      children:columns(layout,row).map(({cell,width})=>{
        const edge={style:bordered(row)?BorderStyle.SINGLE:BorderStyle.NIL,size:5,color:'8794A1'}
        return new TableCell({
          columnSpan:cell.span,width:{size:width*102,type:WidthType.DXA},
          verticalAlign:VerticalAlign.CENTER,shading:{fill:fill(row)},
          borders:{top:edge,bottom:edge,left:edge,right:edge},
          children:[
            ...(cell.photo?[new Paragraph({alignment:AlignmentType.CENTER,children:[
              new ImageRun({type:'jpg',data:cell.photo.image,transformation:fit(cell.photo,width*6.8-16,120)}),
            ]})]:[]),
            ...cell.text.split('\n').map(text=>new Paragraph({
              keepNext:row.kind==='line' && !!rows[index+1]?.cells[0].photo,
              alignment:cell.left?AlignmentType.LEFT:AlignmentType.CENTER,
              spacing:{before:20,after:20,line:285},
              children:[new TextRun({text,font:'宋体',size:row.kind==='title'?34:19,bold:heading(row)})],
            })),
          ],
        })
      }),
    })),
  })
  const doc=new Document({creator:'单据',sections:[{properties:{page:{
    size:{width:11906,height:16838},margin:{top:900,bottom:900,left:850,right:850},
  }},children:[table]}]})
  return Packer.toBlob(doc)
}

// Render the user's local CJK font without uploading document data or fetching fonts.
export async function pdf(layout:Layout) {
  const {jsPDF}=await import('jspdf')
  const images=new Map<string,HTMLImageElement>()
  for(const {cells} of layout.rows) {
    const photo=cells[0].photo
    if(!photo||images.has(photo.model))continue
    const image=new Image()
    image.src=photo.image
    await image.decode()
    images.set(photo.model,image)
  }
  const file=new jsPDF({unit:'pt',format:'a4',compress:true})
  const canvas=document.createElement('canvas')
  canvas.width=1785
  canvas.height=2526
  const ctx=canvas.getContext('2d')!
  ctx.scale(3,3)
  const font=(row:Row)=> (heading(row)?'bold ':'')+(row.kind==='title'?18:9)+'px "Microsoft YaHei", "PingFang SC", sans-serif'
  const flush=()=>file.addImage(canvas,'PNG',0,0,595,842)
  let y=0
  function page() {
    if (y) { flush(); file.addPage() }
    y=38
    ctx.fillStyle='white'
    ctx.fillRect(0,0,595,842)
    ctx.fillStyle='#526378'
    ctx.font='9px sans-serif'
    ctx.textAlign='center'
    ctx.fillText(String(file.getNumberOfPages()),297,819)
  }
  function measure(row:Row) {
    ctx.font=font(row)
    const data=columns(layout,row).map(({cell,width})=>({
      cell,width:width*5.35,lines:wrap(cell.text,width*5.35-8,s=>ctx.measureText(s).width),
    }))
    const height=row.kind==='title'?42:Math.max(row.cells[0].photo?120:0,Math.max(...data.map(c=>c.lines.length))*14+12)
    return {data,height}
  }
  function draw(row:Row,next?:Row) {
    const {data,height}=measure(row)
    // Keep the product name and its photo together at page boundaries.
    const reserve=row.kind==='line' && next?.cells[0].photo ? measure(next).height : 0
    if(y+height+reserve>799) {
      page()
      if(layout.rows[3]?.kind==='head' && row.kind!=='head') draw(layout.rows[3])
    }
    ctx.font=font(row)
    let x=30
    for (const {cell,width,lines} of data) {
      ctx.fillStyle='#'+fill(row)
      ctx.fillRect(x,y,width,height)
      if(bordered(row)) {
        ctx.strokeStyle='#8794a1'
        ctx.lineWidth=.55
        ctx.strokeRect(x,y,width,height)
      }
      ctx.textAlign=cell.left?'left':'center'
      ctx.textBaseline='middle'
      ctx.fillStyle='#172839'
      if(cell.photo) {
        const size=fit(cell.photo,width-16,94)
        ctx.drawImage(images.get(cell.photo.model)!,x+(width-size.width)/2,y+(height-16-size.height)/2,size.width,size.height)
      }
      lines.forEach((t,i)=>ctx.fillText(t,x+(cell.left?4:width/2),y+(cell.photo?height-10:height/2)+(i-(lines.length-1)/2)*14))
      x+=width
    }
    y+=height
  }
  page()
  const rows=paperRows(layout)
  rows.forEach((row,i)=>draw(row,rows[i+1]))
  flush()
  return file.output('blob')
}

export async function download(layout:Layout,format:'xlsx'|'docx'|'pdf',name:string) {
  const blob=await ({xlsx:excel,docx:word,pdf})[format](layout)
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob)
  a.download=name.replace(/[\\/:*?"<>|]/g,'_')+'.'+format
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
