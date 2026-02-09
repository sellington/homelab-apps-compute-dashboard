document.addEventListener('DOMContentLoaded', () => {
    const grid = document.getElementById('dashboard-grid');
    const template = document.getElementById('card-template');

    // Store update functions for each gauge
    const updaters = {}; // Map: hostLabel -> { main: fn(val), cores: { coreId: fn(val) } }

    async function fetchData() {
        try {
            const resp = await fetch('/api/compute');
            const data = await resp.json();
            updateDashboard(data);
        } catch (e) {
            console.error('Fetch error:', e);
        }
    }

    // SVG Gauge Generator
    function createSVGGauge(container, value, size = 100, isSmall = false) {
        // Clear container
        container.innerHTML = '';

        const radius = size / 2;
        const strokeWidth = isSmall ? 4 : 12;
        const center = radius;
        // Arc spans 240 degrees ( from 150 to 390 is 240 span? No. 
        // 135 deg to 45 deg is 270 span. Let's do a 220 deg arc (-20 to 200? no. 160 to 380)
        // Let's standard speedometer: Start at 135 (bottom left), end at 45 (bottom right) -> span 270.
        // Or Start 150, end 30 (span 240). Let's do 240.

        const startAngle = 150;
        const endAngle = 390; // 150 + 240
        const totalAngle = endAngle - startAngle;

        // Helper to get coordinates
        function polarToCartesian(centerX, centerY, radius, angleInDegrees) {
            const angleInRadians = (angleInDegrees - 90) * Math.PI / 180.0;
            return {
                x: centerX + (radius * Math.cos(angleInRadians)),
                y: centerY + (radius * Math.sin(angleInRadians))
            };
        }

        function describeArc(x, y, radius, startAngle, endAngle) {
            const start = polarToCartesian(x, y, radius, endAngle);
            const end = polarToCartesian(x, y, radius, startAngle);
            const largeArcFlag = endAngle - startAngle <= 180 ? "0" : "1";

            return [
                "M", start.x, start.y,
                "A", radius, radius, 0, largeArcFlag, 0, end.x, end.y
            ].join(" ");
        }

        // Create SVG
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("width", size);
        svg.setAttribute("height", size);
        svg.setAttribute("viewBox", `0 0 ${size} ${size}`);

        // Track Background
        const bgPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
        bgPath.setAttribute("d", describeArc(center, center, radius - strokeWidth, startAngle, endAngle));
        bgPath.setAttribute("fill", "none");
        bgPath.setAttribute("stroke", "#30363d"); // Dark gray
        bgPath.setAttribute("stroke-width", strokeWidth);
        bgPath.setAttribute("stroke-linecap", "round");
        svg.appendChild(bgPath);

        // Value Path
        const valPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
        valPath.setAttribute("fill", "none");
        valPath.setAttribute("stroke", "#2ea043"); // Initial green
        valPath.setAttribute("stroke-width", strokeWidth);
        valPath.setAttribute("stroke-linecap", "round");
        // Initial empty state
        valPath.setAttribute("d", describeArc(center, center, radius - strokeWidth, startAngle, startAngle));
        svg.appendChild(valPath);

        // Text (Only for small ones? No, main one has external text)
        // If small, maybe simple text in center?
        if (isSmall) {
            const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
            text.setAttribute("x", center);
            text.setAttribute("y", center + 5);
            text.setAttribute("text-anchor", "middle");
            text.setAttribute("fill", "#e6edf3");
            text.setAttribute("font-size", "12px");
            text.setAttribute("font-weight", "600");
            text.textContent = "0%";
            svg.appendChild(text);

            container.updateText = (v) => { text.textContent = v + "%"; };
        }

        container.appendChild(svg);

        // Update Function
        const update = (newVal) => {
            // Cap at 100
            const v = Math.min(Math.max(newVal, 0), 100);
            const angle = startAngle + (totalAngle * (v / 100));
            valPath.setAttribute("d", describeArc(center, center, radius - strokeWidth, startAngle, angle));

            // Color logic
            let color = "#2ea043"; // Green
            if (v > 60) color = "#db6d28"; // Orange
            if (v > 85) color = "#da3633"; // Red
            valPath.setAttribute("stroke", color);

            if (isSmall && container.updateText) {
                container.updateText(v);
            }
        };

        // Initialize
        update(value);

        return update;
    }

    function updateDashboard(data) {
        // Clear loading
        if (grid.querySelector('.loading')) {
            grid.innerHTML = '';
        }

        data.forEach(host => {
            let card = document.getElementById(`card-${host.label.replace(/\s+/g, '-')}`);
            let isNew = false;

            if (!card) {
                isNew = true;
                const clone = template.content.cloneNode(true);
                card = clone.querySelector('.compute-card');
                card.id = `card-${host.label.replace(/\s+/g, '-')}`;

                card.querySelector('.host-label').textContent = host.label;
                card.querySelector('.host-type').textContent = `${host.type} / ${host.mode}`;

                if (host.metrics.model) {
                    card.querySelector('.model-name').textContent = host.metrics.model;
                }

                // Setup Main Gauge
                const mainGaugeContainer = card.querySelector('.overall-gauge-container');
                // Remove canvas if present from connection
                mainGaugeContainer.innerHTML = '';

                // Initialize updater
                if (!updaters[host.label]) updaters[host.label] = { cores: {} };

                updaters[host.label].main = createSVGGauge(mainGaugeContainer, host.metrics.overall, 160, false);

                // Setup Cores if available
                if (host.metrics.cores && host.metrics.cores.length > 0) {
                    const coresContainer = card.querySelector('.cores-container');
                    const coresGrid = card.querySelector('.cores-grid');
                    coresContainer.style.display = 'block';

                    host.metrics.cores.forEach(core => {
                        const coreItem = document.createElement('div');
                        coreItem.className = 'core-item';

                        const gaugeContainer = document.createElement('div');
                        gaugeContainer.className = 'core-gauge-container';

                        const label = document.createElement('div');
                        label.className = 'core-label';
                        label.textContent = `CPU ${core.id}`;

                        coreItem.appendChild(gaugeContainer);
                        coreItem.appendChild(label);
                        coresGrid.appendChild(coreItem);

                        updaters[host.label].cores[core.id] = createSVGGauge(gaugeContainer, core.usage, 60, true);
                    });
                }

                grid.appendChild(card);
            }

            // Update Values
            if (!isNew || isNew) { // Runs on new too just to be safe
                // Update Main
                if (updaters[host.label] && updaters[host.label].main) {
                    updaters[host.label].main(host.metrics.overall);
                }

                // Update text under main gauge
                const valText = card.querySelector('.gauge-value');
                if (valText) valText.textContent = `${host.metrics.overall}%`;

                // Update Cores
                if (host.metrics.cores) {
                    host.metrics.cores.forEach(core => {
                        if (updaters[host.label].cores[core.id]) {
                            updaters[host.label].cores[core.id](core.usage);
                        }
                    });
                }
            }
        });
    }

    // Poll every 2 seconds
    fetchData();
    setInterval(fetchData, 2000);
});
