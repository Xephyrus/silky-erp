/**
 * Split subcontract-order.service into CRUD / issue / fulfillment + support.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('apps/api/src/modules/manufacturing');
const full = fs
  .readFileSync(path.join(root, 'subcontract-order.service.ts'), 'utf8')
  .replace(/\r\n/g, '\n');

function write(name, content) {
  fs.writeFileSync(path.join(root, name), content.replace(/\n{3,}/g, '\n\n'), 'utf8');
  console.log('wrote', name, `(${content.split('\n').length} lines)`);
}

const headerEnd = full.indexOf('@Injectable()');
const moduleHelpersStart = full.indexOf('\nfunction rethrowBomExplode');
const moduleHelpers = full.slice(moduleHelpersStart, headerEnd);

const m = {
  list: full.indexOf('\n  async listSubcontractOrders('),
  issue: full.indexOf('\n  async issueSubcontractOrder('),
  receive: full.indexOf('\n  async receiveSubcontractOrder('),
  postIssue: full.indexOf('\n  private async postIssueWipGl('),
  postComplete: full.indexOf('\n  private async postCompleteWipGl('),
  explode: full.indexOf('\n  private async explodeLeafRequirements('),
};
for (const [k, v] of Object.entries(m)) {
  if (v < 0) throw new Error(`missing ${k}`);
}

const crudMethods = full.slice(m.list + 1, m.issue);
const issueMethods = full.slice(m.issue + 1, m.receive);
const fulfillMethods = full.slice(m.receive + 1, m.postIssue);
const issueGl = full.slice(m.postIssue + 1, m.postComplete);
const fulfillGl = full.slice(m.postComplete + 1, m.explode);
const sharedTail = full.slice(m.explode + 1).replace(/\n}\s*$/, '\n');

function publicize(src) {
  return src
    .replaceAll('  private async postIssueWipGl(', '  async postIssueWipGl(')
    .replaceAll('  private async postUnissueWipGl(', '  async postUnissueWipGl(')
    .replaceAll('  private async postCompleteWipGl(', '  async postCompleteWipGl(')
    .replaceAll('  private async applyManufactureUnitCost(', '  async applyManufactureUnitCost(')
    .replaceAll(
      '  private async resolveLastPurchaseUnitPrices(',
      '  async resolveLastPurchaseUnitPrices(',
    )
    .replaceAll('  private async explodeLeafRequirements(', '  async explodeLeafRequirements(')
    .replaceAll('  private normalizeNotes(', '  normalizeNotes(')
    .replaceAll('  private normalizeDueDate(', '  normalizeDueDate(')
    .replaceAll('  private async toDto(', '  async toDto(');
}

function toSupportCalls(src) {
  return src
    .replaceAll('this.toDto(', 'this.support.toDto(')
    .replaceAll('this.normalizeNotes(', 'this.support.normalizeNotes(')
    .replaceAll('this.normalizeDueDate(', 'this.support.normalizeDueDate(')
    .replaceAll('this.explodeLeafRequirements(', 'this.support.explodeLeafRequirements(')
    .replaceAll('this.postIssueWipGl(', 'this.support.postIssueWipGl(')
    .replaceAll('this.postUnissueWipGl(', 'this.support.postUnissueWipGl(')
    .replaceAll('this.postCompleteWipGl(', 'this.support.postCompleteWipGl(')
    .replaceAll('this.applyManufactureUnitCost(', 'this.support.applyManufactureUnitCost(')
    .replaceAll(
      'this.resolveLastPurchaseUnitPrices(',
      'this.support.resolveLastPurchaseUnitPrices(',
    );
}

// Support
write(
  'subcontract-order-support.ts',
  `import {
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { BomExplosionMode } from '@silky/common';
import type {
  SubcontractOrderDto,
  SubcontractOrderLineDto,
} from '@silky/contracts';
import {
  ItemEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  StockLevelEntity,
  SubcontractOrderEntity,
  SubcontractOrderLineEntity,
} from '@silky/database';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { moneyProduct, round4 } from '../finance/gl-math.util.js';
import { GlService } from '../finance/gl.service.js';
import { blendUnitCost, roundUnitCost } from '../inventory/unit-cost.util.js';
import { BomService } from './bom.service.js';
import {
  BomExplodeError,
  explodeBomToLeaves,
} from './bom-explode.util.js';
import {
  addIssuedWipCostLayer,
  allocateWipReversalAmounts,
  issueLineAmount,
  nextGlEventSourceId,
  pickLatestPurchaseUnitPrices,
  planIssuedWipReversal,
  releaseWipAmount,
  roundWipAmount,
  settleIssuedWipReversal,
  WIP_MATERIAL_PO_STATUSES,
} from './wo-cost.util.js';
${moduleHelpers.replace('function rethrowBomExplode', 'export function rethrowBomExplode').replace('function requirePositiveQty', 'export function requirePositiveQty')}
@Injectable()
export class SubcontractOrderSupportService {
  constructor(
    private readonly bomService: BomService,
    private readonly glService: GlService,
  ) {}

${publicize(issueGl)}
${publicize(fulfillGl)}
${publicize(sharedTail)}
}
`,
);

// CRUD
write(
  'subcontract-order.service.ts',
  `import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import {
  ApprovalDocumentType,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  SubcontractOrderStatus,
} from '@silky/common';
import type {
  CreateSubcontractOrderRequest,
  ListSubcontractOrdersQuery,
  PageMeta,
  SubcontractOrderDto,
  UpdateSubcontractOrderRequest,
} from '@silky/contracts';
import {
  BomEntity,
  SubcontractOrderEntity,
  SubcontractOrderLineEntity,
  VendorEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { requireNonNegativeNumber } from '../../common/number-guard.js';
import { ApprovalWriterService } from '../approval/approval-writer.service.js';
import { moneyProduct, round4 } from '../finance/gl-math.util.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { PurchaseService } from '../purchase/purchase.service.js';
import { BomService } from './bom.service.js';
import {
  requirePositiveQty,
  SubcontractOrderSupportService,
} from './subcontract-order-support.js';

@Injectable()
export class SubcontractOrderService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly support: SubcontractOrderSupportService,
    @InjectRepository(SubcontractOrderEntity)
    private readonly orders: Repository<SubcontractOrderEntity>,
    @InjectRepository(SubcontractOrderLineEntity)
    private readonly orderLines: Repository<SubcontractOrderLineEntity>,
    @InjectRepository(BomEntity)
    private readonly boms: Repository<BomEntity>,
    @InjectRepository(VendorEntity)
    private readonly vendors: Repository<VendorEntity>,
    private readonly bomService: BomService,
    private readonly inventoryService: InventoryService,
    private readonly purchaseService: PurchaseService,
    private readonly approvalWriter: ApprovalWriterService,
  ) {}

${toSupportCalls(crudMethods)}
}
`,
);

// Issue
write(
  'subcontract-order-issue.service.ts',
  `import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import {
  SerialNumberSourceType,
  StockMovementType,
  SubcontractOrderStatus,
} from '@silky/common';
import type {
  IssueSubcontractOrderRequest,
  SubcontractOrderDto,
  UnissueSubcontractOrderRequest,
} from '@silky/contracts';
import {
  SubcontractOrderEntity,
  SubcontractOrderLineEntity,
} from '@silky/database';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { round4 } from '../finance/gl-math.util.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { expectedIssuedSerialCount } from './issued-serial-count.util.js';
import {
  addIssuedWipCostLayer,
  issueLineAmount,
  roundWipAmount,
} from './wo-cost.util.js';
import {
  requirePositiveQty,
  SubcontractOrderSupportService,
} from './subcontract-order-support.js';

@Injectable()
export class SubcontractOrderIssueService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly support: SubcontractOrderSupportService,
    private readonly inventoryService: InventoryService,
  ) {}

${toSupportCalls(issueMethods)}
}
`,
);

// Fulfillment
write(
  'subcontract-order-fulfillment.service.ts',
  `import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import {
  QualityInspectionSourceType,
  SerialNumberSourceType,
  StockMovementType,
  SubcontractOrderStatus,
} from '@silky/common';
import type {
  ReceiveSubcontractOrderRequest,
  SubcontractOrderDto,
} from '@silky/contracts';
import {
  SubcontractOrderEntity,
  SubcontractOrderLineEntity,
} from '@silky/database';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { ApprovalWriterService } from '../approval/approval-writer.service.js';
import { moneyProduct, round4 } from '../finance/gl-math.util.js';
import { GlService } from '../finance/gl.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { PurchaseService } from '../purchase/purchase.service.js';
import { backflushIssueQuantity } from './backflush.util.js';
import { parseBooleanFlag } from './boolean-input.util.js';
import { expectedIssuedSerialCount } from './issued-serial-count.util.js';
import {
  addIssuedWipCostLayer,
  issueLineAmount,
  nextGlEventSourceId,
  roundWipAmount,
} from './wo-cost.util.js';
import {
  requirePositiveQty,
  SubcontractOrderSupportService,
} from './subcontract-order-support.js';

@Injectable()
export class SubcontractOrderFulfillmentService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly support: SubcontractOrderSupportService,
    private readonly inventoryService: InventoryService,
    private readonly glService: GlService,
    private readonly purchaseService: PurchaseService,
    private readonly approvalWriter: ApprovalWriterService,
  ) {}

${toSupportCalls(fulfillMethods)}
}
`,
);

console.log('done');
