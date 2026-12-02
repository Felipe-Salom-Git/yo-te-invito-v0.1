import { Injectable, NotFoundException } from '@nestjs/common';
import { EventStatus, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ProfilesAuthorizationService } from '../common/profiles-authorization.service';
import { mergePublicEventVisibility } from '../common/utils/event-public-visibility.util';
import { ErrorCode } from '@yo-te-invito/shared';
import { isConsumerRestrictedStaffRole } from '../common/guards/not-staff-account.guard';

type OptionalViewer = { id: string; tenantId: string; role: string } | undefined;

/**
 * Authenticated internal staff (MARKETING) is excluded from commercial visitor metrics (M1.1-S2). Anonymous
 * visitors are never identified or fingerprinted here: they keep being counted exactly as before.
 * El staff autenticado queda fuera de las métricas comerciales; los visitantes anónimos no se identifican.
 */
function isStaffViewer(viewer: OptionalViewer): boolean {
  return !!viewer && isConsumerRestrictedStaffRole(viewer.role);
}

@Injectable()
export class PublicEngagementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly profilesAuth: ProfilesAuthorizationService,
  ) {}

  async recordEventView(
    tenantId: string,
    eventId: string,
    viewer?: OptionalViewer,
  ): Promise<{ recorded: boolean }> {
    const event = await this.prisma.event.findFirst({
      where: mergePublicEventVisibility({
        id: eventId,
        tenantId,
        deletedAt: null,
        status: EventStatus.APPROVED,
      }),
      select: {
        id: true,
        producerId: true,
        producerProfileId: true,
      },
    });

    if (!event) {
      throw new NotFoundException({
        code: ErrorCode.EVENT_NOT_FOUND,
        message: 'Event not found',
      });
    }

    if (isStaffViewer(viewer)) {
      return { recorded: false };
    }

    if (await this.shouldSkipEventView(tenantId, event, viewer)) {
      return { recorded: false };
    }

    await this.prisma.event.update({
      where: { id: event.id },
      data: { viewCount: { increment: 1 } },
    });

    return { recorded: true };
  }

  /**
   * Page view for a public GastroProfile ficha (`/gastronomicos/[id]`).
   * Appends GastroProfileView + increments GastroProfile.viewCount.
   * Skips ADMIN and managers of that local. No unique-visitor / IP / fingerprint.
   */
  async recordGastroProfileView(
    tenantId: string,
    gastroProfileId: string,
    viewer?: OptionalViewer,
  ): Promise<{ recorded: boolean }> {
    const profile = await this.prisma.gastroProfile.findFirst({
      where: {
        id: gastroProfileId,
        tenantId,
        status: 'ACTIVE',
        publicEventId: { not: null },
      },
      select: { id: true },
    });

    if (!profile) {
      throw new NotFoundException({
        code: ErrorCode.NOT_FOUND,
        message: 'Gastro location not found',
      });
    }

    if (isStaffViewer(viewer)) {
      return { recorded: false };
    }

    if (viewer) {
      if (viewer.role === Role.ADMIN) {
        return { recorded: false };
      }
      const canManage = await this.profilesAuth.canManageGastroProfile(
        tenantId,
        viewer.id,
        profile.id,
      );
      if (canManage) {
        return { recorded: false };
      }
    }

    await this.prisma.$transaction([
      this.prisma.gastroProfileView.create({
        data: {
          tenantId,
          gastroProfileId: profile.id,
          viewerUserId: viewer?.id ?? null,
        },
      }),
      this.prisma.gastroProfile.update({
        where: { id: profile.id },
        data: { viewCount: { increment: 1 } },
      }),
    ]);

    return { recorded: true };
  }

  async recordProducerProfileView(
    tenantId: string,
    idOrSlug: string,
    viewer?: OptionalViewer,
  ): Promise<{ recorded: boolean }> {
    const profile = await this.prisma.producerProfile.findFirst({
      where: {
        tenantId,
        status: 'ACTIVE',
        OR: [{ id: idOrSlug }, { slug: idOrSlug }],
      },
      select: { id: true },
    });

    if (!profile) {
      throw new NotFoundException({
        code: ErrorCode.NOT_FOUND,
        message: 'Producer not found',
      });
    }

    if (isStaffViewer(viewer)) {
      return { recorded: false };
    }

    if (viewer) {
      if (viewer.role === Role.ADMIN) {
        return { recorded: false };
      }
      const canManage = await this.profilesAuth.canManageProducerProfile(
        tenantId,
        viewer.id,
        profile.id,
      );
      if (canManage) {
        return { recorded: false };
      }
    }

    await this.prisma.producerProfile.update({
      where: { id: profile.id },
      data: { viewCount: { increment: 1 } },
    });

    return { recorded: true };
  }

  private async shouldSkipEventView(
    tenantId: string,
    event: { producerId: string; producerProfileId: string | null },
    viewer?: OptionalViewer,
  ): Promise<boolean> {
    if (!viewer) return false;
    if (viewer.role === Role.ADMIN) return true;
    return this.profilesAuth.canManageEvent(tenantId, viewer.id, event);
  }
}
