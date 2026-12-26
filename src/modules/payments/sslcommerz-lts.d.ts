declare module "sslcommerz-lts" {
  export default class SSLCommerzPayment {
    constructor(storeId: string, storePassword: string, live?: boolean);
    init(data: Record<string, string | number>): Promise<unknown>;
    validate(data: { val_id: string }): Promise<unknown>;
    transactionQueryByTransactionId(data: {
      tran_id: string;
    }): Promise<unknown>;
  }
}
