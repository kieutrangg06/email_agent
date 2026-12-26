import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthService } from './auth.service';

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const authHeader = String(req?.headers?.authorization || '').trim();
    if (!authHeader) {
      throw new UnauthorizedException(
        'Yêu cầu đăng nhập tài khoản Quản trị (Admin/Manager) để thực hiện thao tác này.',
      );
    }

    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    const payload = this.authService.validateToken(token);
    const role = String(payload?.role || '').toUpperCase();

    if (role !== 'ADMIN' && role !== 'MANAGER') {
      throw new ForbiddenException(
        `Tài khoản "${payload?.email || 'unknown'}" (role: ${role || 'AGENT'}) không có quyền Quản trị Email Marketing.`,
      );
    }

    req.user = payload;
    return true;
  }
}
