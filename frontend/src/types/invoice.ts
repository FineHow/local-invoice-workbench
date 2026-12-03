export type RecognitionEngine = 'online' | 'local';

export interface InvoiceItem {
  id?: string;
  name: string;              // 货物或应税劳务、服务名称
  specification?: string;    // 规格型号
  unit?: string;             // 单位
  quantity?: number;         // 数量
  unitPrice?: number;        // 单价
  amount?: number;           // 金额
  taxRate?: string;          // 税率
  taxAmount?: number;        // 税额
}

export interface InvoiceData {
  invoiceType: string;       // 发票类型（增值税电子普通发票、增值税专用发票等）
  invoiceNumber: string;     // 发票号码
  invoiceCode: string;       // 发票代码
  invoiceDate: string;       // 开票日期 (YYYY-MM-DD)
  checkCode: string;         // 校验码
  machineCode?: string;      // 机器编号

  buyerName: string;         // 购买方名称
  buyerTaxId: string;        // 购买方纳税人识别号
  buyerAddressPhone?: string;// 购买方地址电话
  buyerBankAccount?: string; // 购买方开户行及账号

  sellerName: string;        // 销售方名称
  sellerTaxId: string;       // 销售方纳税人识别号
  sellerAddressPhone?: string;// 销售方地址电话
  sellerBankAccount?: string;// 销售方开户行及账号

  totalAmount: number;       // 价税合计(小写)
  totalAmountWords?: string; // 价税合计(大写)
  preTaxAmount: number;      // 不含税合计金额
  taxAmount: number;         // 税额合计
  taxRate?: string;          // 适用主要税率

  items: InvoiceItem[];      // 货物及服务明细清单
  remarks?: string;          // 备注
  confidence: number;        // 置信度 (0 - 100)
}

export interface OcrBlock {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface InvoiceRecord extends InvoiceData {
  rawText?: string;
  ocrBlocks?: OcrBlock[];
  warnings?: string[];
  providerUsed?: string;
  pageNumber?: number;
  id: string;
  fileName: string;
  fileSize: number;
  fileType: string;
  imageUrl: string;
  engineUsed: RecognitionEngine;
  createdAt: string;
  updatedAt: string;
  status: 'pending' | 'processing' | 'success' | 'error';
  errorMessage?: string;
  category: string;          // 财务报销分类：差旅交通、办公耗材、业务招待、IT服务、采购资产等
  isVerified: boolean;       // 是否已核对
}

export interface InvoiceFilterState {
  searchQuery: string;
  invoiceType: string;
  category: string;
  engine: string;
  startDate: string;
  endDate: string;
  minAmount?: number;
  maxAmount?: number;
}
