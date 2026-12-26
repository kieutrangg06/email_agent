import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { FinanceService, InvoiceDto } from './finance.service';

@Controller('api/v1')
export class FinanceController {
  constructor(private readonly financeService: FinanceService) {}

  // 1. Standard finance endpoints
  @Get('finance/invoices')
  async getAllInvoices() {
    return this.financeService.getAllInvoices();
  }

  @Post('finance/invoices')
  async saveInvoice(@Body() body: InvoiceDto) {
    return this.financeService.saveInvoice(body);
  }

  // Endpoint duy nhất n8n Luồng 9 Trigger gọi về Backend
  @Post('finance/n8n-trigger')
  async handleN8nFinanceTrigger(@Body() body: any) {
    return this.financeService.processInvoiceFromTrigger(body);
  }

  // Kế toán trưởng phê duyệt thanh toán / từ chối (Human Approval)
  @Patch('finance/invoices/:id/approve')
  async approveInvoice(@Param('id', ParseIntPipe) id: number, @Body() body?: { approved_by?: string }) {
    return this.financeService.approveInvoiceForPayment(id, body?.approved_by);
  }

  @Patch('finance/invoices/:id/reject')
  async rejectInvoice(
    @Param('id', ParseIntPipe) id: number,
    @Body() body?: { reason?: string; rejected_by?: string },
  ) {
    return this.financeService.rejectInvoice(id, body?.reason, body?.rejected_by);
  }

  // 2. Direct /invoices aliases
  @Get('invoices')
  async getAllInvoicesAlias() {
    return this.financeService.getAllInvoices();
  }

  @Post('invoices')
  async saveInvoiceAlias(@Body() body: InvoiceDto) {
    return this.financeService.saveInvoice(body);
  }

  // 3. CRM invoices webhook alias
  @Post('crm/invoices')
  async saveCrmInvoiceAlias(@Body() body: InvoiceDto) {
    return this.financeService.saveInvoice(body);
  }

  @Get('finance/audit-logs')
  async getAuditLogs() {
    return this.financeService.getAuditLogs();
  }

  @Get('invoices/audit-logs')
  async getAuditLogsAlias() {
    return this.financeService.getAuditLogs();
  }
}
