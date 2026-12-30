import { normalize } from './catalog.ts'

export type Photo = {model:string, image:string, width:number, height:number, source:string}
export type Photos = Map<string,Photo>

// Only strip a variant from the recognized main product, never from compatible accessories.
export function photoKey(name:string) {
  const key=normalize(name).replace(/^dji/,'')
  const aircraft=key.match(/^(?:经纬)?(?:matrice|m)([345](?:td|[det])|30t?|350rtk|400)(?=$|\(|手飞套装|套装|spplus|机场\d套装)/)
  if(aircraft && !/保险|保养|care|服务|维修|关怀/.test(key))return 'm'+aircraft[1]
  const dock=key.match(/^大疆机场([234])(?=$|\(|套装|spplus)/)
  if(dock)return 'dock'+dock[1]
  const payload=key.match(/^禅思(?:zenmuse)?([a-z]\d+t?)(?:\+ppk网络服务)?$/)
  if(payload)return 'zenmuse-'+payload[1]
  if(/^大疆司空2(企业版|商业版)/.test(key))return 'flight-hub-2'
  if(/^(al2d探照灯|as2d喊话器|ap1降落伞)(\+djimatrice5td安装支架)?$/.test(key))return key.split('+')[0]
  return key.replace(/(?:标准|畅飞|旗舰|全能|进阶|长续航|畅飞长续航)?套装(?:\((?:中国|北斗|单北斗)版\))?(?:spplus\+?)?$/,'') || key
}

export async function preparePhoto(model:string,file:File,source='管理员上传'):Promise<Photo> {
  if(!/^image\/(jpeg|png|webp)$/.test(file.type)||file.size>10*1024*1024)
    throw new Error('请选择 10 MB 内的 JPG、PNG 或 WebP 产品图')
  const bitmap=await createImageBitmap(file)
  try {
    const canvas=document.createElement('canvas')
    const scale=Math.min(1,640/Math.max(bitmap.width,bitmap.height))
    const width=canvas.width=Math.max(1,Math.round(bitmap.width*scale))
    const height=canvas.height=Math.max(1,Math.round(bitmap.height*scale))
    const ctx=canvas.getContext('2d')!
    ctx.fillStyle='white'
    ctx.fillRect(0,0,width,height)
    ctx.imageSmoothingQuality='high'
    ctx.drawImage(bitmap,0,0,width,height)
    const image=canvas.toDataURL('image/jpeg',.92)
    if(image.length>300000)throw new Error('图片过大，请压缩后重试')
    return {model,image,width,height,source}
  } finally { bitmap.close() }
}
