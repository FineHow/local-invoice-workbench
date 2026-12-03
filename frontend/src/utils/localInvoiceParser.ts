export function digitToChineseAmount(num: number): string {
  if (num === 0) return '零元整';
  const digits = ['零', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖'];
  const units = ['', '拾', '佰', '仟'];
  const bigUnits = ['', '万', '亿'];

  let s = '';
  const [integerPart, decimalPart = ''] = num.toFixed(2).split('.');
  let intNum = parseInt(integerPart, 10);

  if (intNum === 0) {
    s = '零元';
  } else {
    let bigUnitIndex = 0;
    let result = '';
    while (intNum > 0) {
      const part = intNum % 10000;
      let partStr = '';
      let zero = false;
      let temp = part;
      for (let i = 0; i < 4; i++) {
        const d = temp % 10;
        if (d === 0) {
          if (!zero && partStr.length > 0) {
            zero = true;
            partStr = digits[0] + partStr;
          }
        } else {
          zero = false;
          partStr = digits[d] + units[i] + partStr;
        }
        temp = Math.floor(temp / 10);
      }
      if (part > 0) {
        result = partStr + bigUnits[bigUnitIndex] + result;
      }
      bigUnitIndex++;
      intNum = Math.floor(intNum / 10000);
    }
    s = result + '元';
  }

  const jiao = parseInt(decimalPart[0] || '0', 10);
  const fen = parseInt(decimalPart[1] || '0', 10);
  if (jiao === 0 && fen === 0) {
    s += '整';
  } else {
    if (jiao > 0) s += digits[jiao] + '角';
    if (fen > 0) s += digits[fen] + '分';
  }

  return s;
}
