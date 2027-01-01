// Browser names only influence copy. The save controls always use the live API.
export function browserProfile(env) {
  const {userAgent:ua='', platform='', maxTouchPoints=0, userAgentData:hints} = env.navigator
  const brands = hints?.brands?.map(b => b.brand) || []
  const ios = /iPhone|iPad|iPod/i.test(ua) || (/Mac/.test(platform) && maxTouchPoints > 1)
  const mobile = ios || !!hints?.mobile || /Android|Mobile/i.test(ua)
  let name = '浏览器', embedded = false
  if (/MicroMessenger/i.test(ua)) { name = '微信'; embedded = true }
  else if (/\bQQ\//i.test(ua)) { name = 'QQ'; embedded = true }
  else if (/;\s*wv\)/i.test(ua)) { name = '应用内浏览器'; embedded = true }
  else if (/Edg(e|A|iOS)?\//i.test(ua) || brands.includes('Microsoft Edge')) name = 'Edge'
  else if (/Firefox\/|FxiOS\//i.test(ua)) name = 'Firefox'
  else if (/SamsungBrowser\//i.test(ua)) name = 'Samsung Internet'
  else if (/OPR\/|OPiOS\//i.test(ua) || brands.includes('Opera')) name = 'Opera'
  else if (/MQQBrowser\//i.test(ua)) name = 'QQ 浏览器'
  else if (/Chrome\/|CriOS\//i.test(ua) || brands.includes('Google Chrome')) name = 'Chrome'
  else if (/Safari\//i.test(ua)) name = 'Safari'
  const secure = env.isSecureContext === true
  const canPick = secure && typeof env.showDirectoryPicker === 'function'
  return {name, mobile, ios, embedded, secure, canPick}
}

export function browserTip(profile) {
  if (profile.embedded) return '应用内可能无法保存文件。建议从右上角菜单选择“在浏览器中打开”，再开始下载。'
  if (!profile.secure) return '此页面无法直接写入目录。使用 HTTPS 或本机地址打开后，可在支持的浏览器里选择目录。'
  if (profile.mobile) return '建议先下载一首测试。保存完成前，请让页面保持在前台，避免锁屏。'
  if (profile.canPick) return '批量下载推荐指定目录。浏览器保存无需目录授权。'
  return '当前浏览器未提供直接写入目录的功能。可使用浏览器保存单个文件或分批导出 ZIP。'
}

export function downloadLocation(profile) {
  if (profile.embedded) return '在下载列表里查看保存结果。若没有文件，请用系统浏览器重试。'
  if (profile.ios) return '在“文件”App 的“下载”文件夹中查找。若已更改下载位置，请前往自选目录。'
  if (profile.mobile) return profile.name === 'Chrome'
    ? '打开 Chrome 菜单里的“下载内容”，或在文件管理器中查找。'
    : '通过浏览器的下载列表或手机的文件管理器查看保存结果。'
  if (profile.name === 'Safari') return '从 Safari 工具栏的“下载”按钮查看文件，默认保存在“下载”文件夹。'
  if (profile.name === 'Firefox') return '点击 Firefox 工具栏的下载箭头，打开下载面板查看文件。'
  if (profile.name === 'Edge' || profile.name === 'Chrome') return '在 ' + profile.name + ' 右上角菜单的“下载内容”中查看文件。'
  return '在浏览器下载列表中查看文件和保存位置。'
}
