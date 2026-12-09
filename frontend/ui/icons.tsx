// Small line icons for buttons, drawn in the button's text colour.

function Svg({ size = 18, children }: { size?: number; children: React.ReactNode }) {
	return (
		<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display: 'block', flex: 'none' }}>
			{children}
		</svg>
	);
}

/** An eye, struck through when `off`. */
export const EyeIcon = ({ off }: { off?: boolean }) => (
	<Svg size={20}>
		<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
		<circle cx="12" cy="12" r="3" />
		{off && <line x1="3" y1="3" x2="21" y2="21" />}
	</Svg>
);

export const UndoIcon = () => (
	<Svg>
		<path d="M9 14 4 9l5-5" />
		<path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
	</Svg>
);

export const FolderIcon = () => (
	<Svg>
		<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
	</Svg>
);

export const HistoryIcon = () => (
	<Svg>
		<path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
		<path d="M3 3v5h5" />
		<path d="M12 7v5l3 2" />
	</Svg>
);

export const BackIcon = () => (
	<Svg>
		<path d="M19 12H5" />
		<path d="m12 19-7-7 7-7" />
	</Svg>
);

export const SwapIcon = () => (
	<Svg>
		<path d="M7 4 3 8l4 4" />
		<path d="M3 8h14" />
		<path d="m17 20 4-4-4-4" />
		<path d="M21 16H7" />
	</Svg>
);

/** Lays out an icon and a label inside a button. */
export function WithIcon({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
	return (
		<span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, verticalAlign: 'middle' }}>
			{icon}
			<span>{children}</span>
		</span>
	);
}
