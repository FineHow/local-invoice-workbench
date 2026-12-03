import {useState} from 'react';
import {ArrowUpRight, Copy, Github, Globe, MessageCircle} from 'lucide-react';

const studioWebsite = 'https://xiangsuwuxian.gulu9832.xyz/';
const projectGitHub = 'https://github.com/FineHow/local-invoice-workbench';
const wechatAccount = '像素无限Pixel Infinity';
const acknowledgments = [
  ['Umi-OCR（MIT）', 'https://github.com/hiroi-sora/Umi-OCR'],
  ['PaddleOCR-json', 'https://github.com/hiroi-sora/PaddleOCR-json'],
  ['PaddleX', 'https://github.com/PaddlePaddle/PaddleX'],
  ['invoice_ocr', 'https://github.com/FineHow/invoice_ocr'],
] as const;

export function AboutWorkbench() {
  const [copyStatus, setCopyStatus] = useState('');
  const copyWechatAccount = async () => {
    try {
      await navigator.clipboard.writeText(wechatAccount);
      setCopyStatus('已复制公众号名称');
    } catch {
      setCopyStatus('请选中公众号名称后手动复制');
    }
  };

  return <div className="space-y-4">
    <section aria-labelledby="about-workbench-title" className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex items-center gap-3">
            <img src={`${import.meta.env.BASE_URL}workbench-logo.png`} alt="" className="size-10 shrink-0 object-contain"/>
            <h3 id="about-workbench-title" className="text-lg font-bold text-slate-900">票据识别工作台</h3>
          </div>
          <a href={projectGitHub} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:underline">
            <Github size={15} aria-hidden="true"/>GitHub链接<ArrowUpRight size={13} aria-hidden="true"/>
          </a>
        </div>
        <div className="space-y-2 rounded-xl border border-blue-100 bg-blue-50/70 p-4">
          <h4 className="text-xl font-bold text-blue-950 sm:text-2xl">个人使用版永久开源免费</h4>
          <p className="text-sm leading-relaxed text-slate-700">票据识别工作台是一款用于批量整理和核对票据的桌面工具。支持导入图片、PDF 和压缩包，使用本地离线或云端 OCR 提取票据信息，对照原票逐张核对、补录，并将票据台账和商品明细导出成表。个人使用免费，商用须获得授权</p>
        </div>
      </div>
      <div className="border-t border-slate-200 bg-slate-50 px-4 py-3.5 sm:px-5">
        <h4 className="font-semibold text-slate-900">开源鸣谢</h4>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-600">Windows 本地识别通过 Umi-OCR 调用 PaddleOCR-json。感谢 Umi-OCR、飞桨 OCR 生态与 PaddleX 项目的开源贡献。工作台也参考了工作室 FineHow 早期开源项目 invoice_ocr。</p>
        <ul className="mt-2.5 flex flex-wrap gap-2">
          {acknowledgments.map(([label, url]) => <li key={url}>
            <a href={url} target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-blue-700 hover:border-blue-200 hover:bg-blue-50">
              {label}<ArrowUpRight size={13} aria-hidden="true"/>
            </a>
          </li>)}
        </ul>
      </div>
    </section>
    <section aria-labelledby="about-studio-title" className="rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
      <div className="flex items-center gap-3">
        <img src={`${import.meta.env.BASE_URL}studio-logo.png`} alt="" className="size-11 shrink-0 rounded-xl"/>
        <div>
          <h3 id="about-studio-title" className="text-lg font-bold text-slate-900">像素无限工作室</h3>
          <p className="text-xs text-slate-600">Pixel Infinity</p>
        </div>
      </div>
      <p className="mt-3 leading-relaxed text-slate-700">我们是像素无限工作室，制作实用软件和创意内容，也提供企业工作流定制开发与培训服务。</p>
      <p className="mt-1.5 leading-relaxed text-slate-700">如果你喜欢这个软件，想了解我们的新作品，或有改进建议，欢迎通过下方方式找到我们。</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="@container rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="flex flex-col gap-2.5 @min-[230px]:flex-row @min-[230px]:items-center">
            <div className="min-w-0 flex-1">
              <h4 className="flex items-center gap-1.5 font-semibold"><MessageCircle size={16} className="text-emerald-700" aria-hidden="true"/>微信公众号</h4>
              <p className="mt-1 select-text break-words text-xs font-medium text-slate-700">{wechatAccount}</p>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">微信扫码关注，欢迎在公众号留言告诉我们你的建议和想法，我们会积极回应。</p>
              <button type="button" onClick={() => void copyWechatAccount()} className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:underline">
                <Copy size={14} aria-hidden="true"/>复制公众号名称
              </button>
              {copyStatus && <p role="status" className="mt-1 text-xs text-slate-600">{copyStatus}</p>}
            </div>
            <img src={`${import.meta.env.BASE_URL}wechat.jpg`} width={258} height={258}
              alt="像素无限Pixel Infinity 微信公众号二维码"
              className="size-32 max-w-full shrink-0 rounded-lg border border-slate-200 bg-white object-contain" />
          </div>
        </div>
        <div className="flex flex-col items-start rounded-xl border border-slate-200 bg-white p-3.5">
          <h4 className="flex items-center gap-1.5 font-semibold"><Globe size={16} className="text-blue-700" aria-hidden="true"/>工作室官网</h4>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">有项目合作、软件定制或其他咨询，欢迎通过官网公布的联系方式联系我们。</p>
          <a href={studioWebsite} target="_blank" rel="noopener noreferrer"
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100">
            访问工作室官网<ArrowUpRight size={14} aria-hidden="true"/>
          </a>
        </div>
      </div>
    </section>
  </div>;
}
