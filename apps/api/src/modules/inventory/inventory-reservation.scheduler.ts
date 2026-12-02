import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { StockOperationsService } from './stock-operations.service';

/**
 * Reserve by date (Odoo: the stock scheduler cron). Every INVENTORY_RESERVATION_INTERVAL_MINUTES (default 60, 0 switches it off) the
 * operations of a type that reserves by date are reserved once their scheduled date is within the days set on the type.
 */
@Injectable()
export class InventoryReservationScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(InventoryReservationScheduler.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly operations: StockOperationsService) {}

  onModuleInit(): void {
    const minutes = Number(process.env.INVENTORY_RESERVATION_INTERVAL_MINUTES ?? 60);
    if (!(minutes > 0)) return;
    this.timer = setInterval(() => void this.runOnce(), Math.max(1_000, minutes * 60_000));
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async runOnce(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      const reserved = await this.operations.reserveDueOperations();
      if (reserved > 0) this.logger.log(`Scheduled reservation: ${reserved} operation(s) reserved`);
      return reserved;
    } catch (err) {
      this.logger.warn(`Scheduled reservation failed: ${err instanceof Error ? err.message : String(err)}`);
      return 0;
    } finally {
      this.running = false;
    }
  }
}
