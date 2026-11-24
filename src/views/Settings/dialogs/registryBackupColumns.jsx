import { Download, FolderOpen, RotateCcw, Trash2 } from 'lucide-vue-next';

import { Button } from '@/components/ui/button';
import { TooltipWrapper } from '@/components/ui/tooltip';
import { i18n } from '@/plugins';
import { formatDateFilter } from '@/shared/utils';

const { t } = i18n.global;

export const createColumns = ({
    onRestore,
    onSaveToFile,
    onDelete,
    onShowFile
}) => {
    const actions = [
        ['dialog.registry_backup.restore', RotateCcw, onRestore],
        ['dialog.registry_backup.save_to_file', Download, onSaveToFile],
        ['dialog.registry_backup.delete', Trash2, onDelete],
        [
            'view.settings.advanced.advanced.sqlite_table_size.account_backup_show',
            FolderOpen,
            onShowFile
        ]
    ].filter(([, , action]) => action);

    return [
        {
            id: 'name',
            accessorKey: 'name',
            header: () => t('dialog.registry_backup.name'),
            meta: {
                stretch: true
            },
            cell: ({ row }) => <span>{row.original?.name}</span>
        },
        {
            id: 'date',
            accessorFn: (row) => {
                const v = row?.date;
                if (typeof v === 'number') return v;
                const ts = Date.parse(String(v ?? ''));
                return Number.isFinite(ts) ? ts : 0;
            },
            header: ({ column }) => (
                <button
                    class="inline-flex items-center cursor-pointer"
                    onClick={() => {
                        const sorted = column.getIsSorted();
                        column.toggleSorting(sorted === 'asc');
                    }}
                >
                    {t('dialog.registry_backup.date')}
                </button>
            ),
            size: 170,
            cell: ({ row }) => (
                <span>{formatDateFilter(row.original?.date, 'long')}</span>
            )
        },
        {
            id: 'action',
            header: () => t('dialog.registry_backup.action'),
            enableSorting: false,
            size: actions.length > 1 ? 120 : 70,
            meta: {
                tdClass: 'text-right'
            },
            cell: ({ row }) => {
                const original = row.original;
                return (
                    <div class="inline-flex items-center justify-end gap-1">
                        {actions.map(([key, Icon, action]) => (
                            <TooltipWrapper
                                key={key}
                                side="top"
                                content={t(key)}
                            >
                                <Button
                                    size="icon-sm"
                                    variant="ghost"
                                    class="button-pd-0"
                                    aria-label={t(key)}
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        action(original);
                                    }}
                                >
                                    <Icon />
                                </Button>
                            </TooltipWrapper>
                        ))}
                    </div>
                );
            }
        }
    ];
};
