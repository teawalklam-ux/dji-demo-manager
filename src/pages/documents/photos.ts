import { normalize } from './catalog.ts'

export type Photo = {model:string, image:string, width:number, height:number, source:string}
export type Photos = Map<string,Photo>

// Match whole normalized SKU names before stripping any kit suffix.
// Similar accessory names and unverified variants keep their own image keys.
const sharedPhotos = new Map<string,string>([
  ['o4地面站(单北斗)', 'o4地面站'],
  ['d-rtk3bd中继站固定部署版', 'd-rtk3中继站固定部署'],
  ['mavic3multispectral(中国版)+三电一管', 'mavic3multispectral(中国版)'],
  ['t55农业无人飞机旗舰套装(rp)-大屏遥控器', 't55农业无人飞机标准套装(rp)-大屏遥控器'],
  ['mavic4pro畅飞套装(djirc2,增强图传)', 'mavic4pro'],
  ['mini5pro畅飞套装(djirc-n3)', 'mini5pro'],
  ['neo2体感畅飞套装', 'neo2'],
  ['neo2畅飞套装(仅飞行器)', 'neo2'],
  ['neo2(仅飞行器)', 'neo2'],
  ['avata360畅飞套装(djirc2,增强图传)', 'avata360(djirc2,增强图传)'],
  ['avata360体感畅飞套装(cn)', 'avata360(djirc2,增强图传)'],
  ['neo套装(全球版)', 'neo'],
  ['neo体感畅飞套装', 'neo'],
  ['litox1畅飞套装(djirc-n3)', 'litox1'],
  ['litox1畅飞套装(djirc2)', 'litox1'],
  ['litox1长续航畅飞套装(djirc2)', 'litox1'],
  ['lito1畅飞套装(djirc-n3)', 'lito1'],
  ['mavic3classic(djirc)(中国)', 'mavic3classic(仅飞行器)'],
  ['mavic3pro(djirc)(北美)', 'mavic3pro畅飞套装(djirc)'],
  ['mavic3pro(djirc)(中国)', 'mavic3pro畅飞套装(djirc)'],
  ['air3畅飞套装(djirc-n2)', 'air3(djirc-n2)'],
  ['air3s畅飞套装(djirc-n3)', 'air3s(djirc-n3)'],
  ['flip畅飞套装(带屏遥控器)(全球)', 'flip(全球)'],
  ['flip带屏遥控器版(全球)', 'flip(全球)'],
  ['osmo360畅拍套装', 'osmo360'],
  ['osmo360摩托车/山地车骑行套装', 'osmo360'],
  ['osmo360畅玩套装', 'osmo360'],
  ['osmo360人气套装', 'osmo360'],
  ['osmonano(128gb)', 'osmonano(64gb)'],
  ['osmonano随行套装', 'osmonano(64gb)'],
  ['osmoaction6畅拍套装', 'osmoaction6'],
  ['osmoaction6轻享套装', 'osmoaction6'],
  ['osmoaction6拓展套装', 'osmoaction6'],
  ['osmoaction6街拍套装礼盒', 'osmoaction6'],
  ['osmoaction6街拍大师套装', 'osmoaction6'],
  ['osmomobile8单机版', 'osmomobile8'],
  ['osmomobile8pvlog套装', 'osmomobile8p'],
  ['osmomobile9麦克风套装', 'osmomobile9'],
  ['osmoaction5pro畅拍套装', 'osmoaction5pro'],
  ['inspire3(基础版)', 'inspire3'],
  ['rs3pro套装(全球)', 'rs3pro(全球版)'],
  ['rs4pro套装(除阿联酋、台湾)', 'rs4pro(除阿联酋)'],
  ['rs4pro套装(2026)', 'rs4pro(除阿联酋)'],
  ['rs4套装(除阿联酋、台湾、中国大陆外)', 'rs4(除阿联酋、中国大陆外)'],
])

// Only strip a variant from the recognized main product, never from compatible accessories.
export function photoKey(name:string) {
  const key=normalize(name).replace(/^dji/,'')
  const shared=sharedPhotos.get(key)
  if(shared)return shared
  // FC200 shares a photo per lifting system. FC100 also distinguishes the charger.
  const fc200=key.match(/^(flycart200(?:标准吊运|旗舰空吊))套装\((?:rt充电站版|不含充发|充电器版|c12000)\)(?:单北斗)?$/)
  if(fc200)return fc200[1]
  const fc100=key.match(/^(flycart100(?:标准|旗舰)套装\(充电[站器]版\))单北斗$/)
  if(fc100)return fc100[1]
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
