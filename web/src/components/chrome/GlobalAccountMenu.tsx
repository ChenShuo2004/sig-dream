import { use, useState } from 'react';
import RiKey2Line from 'open-design-ui/icons/key-2-line';
import RiSettings3Line from 'open-design-ui/icons/settings-3-line';
import { Avatar } from 'open-design-ui/avatar';
import { Button } from 'open-design-ui/button';
import { Divider } from 'open-design-ui/divider';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from 'open-design-ui/popover';
import { PortalContainer } from '../../productRoot';
import { useAppStore } from '../../store/useAppStore';
import { useI18n } from '../../store/useI18n';
import { formatUsd } from '../../utils/accountBilling';
import './global-account-menu.css';

export function GlobalAccountMenu() {
  const t = useI18n();
  const locale = useAppStore((s) => s.locale);
  const project = useAppStore((s) => s.getActiveProject());
  const providers = useAppStore((s) => s.providers);
  const openModal = useAppStore((s) => s.openModal);
  const portalContainer = use(PortalContainer);

  const [menuOpen, setMenuOpen] = useState(false);

  const isZh = locale === 'zh-CN';
  const projectSpendUsd = project?.totalCostUsd ?? 0;
  const configuredCount = providers.filter(
    (p) => p.enabled && p.kind !== 'opendesign-account' && Boolean(p.hasApiKey || p.apiKey?.trim() || p.kind === 'local-video'),
  ).length;

  return (
    <div className="otv-row1-account-group" data-testid="global-account-menu">
      <Button
        type="button"
        variant="secondary"
        size="xs"
        className="otv-row1-signin-btn"
        icon={<RiKey2Line size={12} aria-hidden="true" />}
        onClick={() => openModal('settings', 'providers')}
        title={isZh ? '配置本地模型与 API 密钥' : 'Configure local models & API keys'}
      >
        <span className="otv-row1-btn-label">
          {configuredCount > 0
            ? isZh
              ? `已就绪 (${configuredCount})`
              : `Ready (${configuredCount})`
            : isZh
              ? '配置模型'
              : 'API Keys'}
        </span>
      </Button>

      <Popover open={menuOpen} onOpenChange={setMenuOpen}>
        <PopoverTrigger
          render={
            <Button
              type="button"
              variant="plain"
              className="otv-row1-account-pill"
              data-testid="canvas-cost-pill"
              title={t.workspace.projectSpendTooltip(formatUsd(projectSpendUsd))}
              aria-label={t.workspace.inspectProjectSpend}
            >
              <Avatar
                size={20}
                variant="accent"
                fallback="S"
                aria-label="sig-dream"
              />
              <span className="otv-row1-cost-amount otv-row1-btn-label">
                {formatUsd(projectSpendUsd)}
              </span>
            </Button>
          }
        />
        <PopoverContent
          placement="bottom-end"
          arrow={false}
          sideOffset={6}
          container={portalContainer}
          positionerClassName="otv-od-positioner"
          className="otv-popover otv-row1-billing-popover"
          data-testid="canvas-billing-popover"
        >
          <div className="otv-row1-account-summary">
            <div className="otv-row1-billing-head">
              <div className="otv-row1-billing-title-group">
                <PopoverTitle className="otv-row1-account-name">
                  {isZh ? 'sig-dream 本地工作站' : 'sig-dream Local Studio'}
                </PopoverTitle>
              </div>
            </div>
            <div className="otv-subtle otv-row1-billing-meta">
              {isZh ? '100% 本地优先 · 自有 API 密钥直连' : '100% Local-First · Direct BYOK'}
            </div>
          </div>

          <div className="otv-row1-spend-block">
            <div className="otv-row1-billing-head">
              <span className="otv-row1-spend-label">{t.workspace.projectSpendLabel}</span>
              <span data-testid="canvas-popover-project-spend" className="otv-row1-spend-value">
                {formatUsd(projectSpendUsd)}
              </span>
            </div>
            <span className="otv-subtle otv-row1-billing-meta">
              {isZh ? '根据当前项目画布节点模型累计预估。' : 'Estimated from nodes in the current project.'}
            </span>
          </div>

          <Divider hairline="subtle" />

          <div className="otv-row1-account-links">
            <Button
              type="button"
              variant="plain"
              className="otv-nav-item"
              onClick={() => {
                setMenuOpen(false);
                openModal('settings', 'providers');
              }}
            >
              <RiKey2Line size={14} aria-hidden="true" />
              <span>{isZh ? '模型与 API 密钥' : 'Models & API Keys'}</span>
            </Button>
            <Button
              type="button"
              variant="plain"
              className="otv-nav-item"
              onClick={() => {
                setMenuOpen(false);
                openModal('settings', 'general');
              }}
            >
              <RiSettings3Line size={14} aria-hidden="true" />
              <span>{t.app.settings}</span>
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
