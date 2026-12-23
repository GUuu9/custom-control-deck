let offset = 0;
const pad = n => String(n).padStart(2, '0');

export function onRender({ canvas, width, height, theme, layout, gesture, now, font, language }) {
  const cx = width/2, cy = height/2;
  function label(value, x, y, size, color = theme.text, maxWidth = width-6) {
    canvas.font = 'bold ' + size + 'px ' + (font ? JSON.stringify(font) + ', ' : '') + 'sans-serif';
    canvas.fillStyle = color;
    canvas.fillText(value, x, y, maxWidth);
  }
  const year = now.getFullYear(), month = now.getMonth(), today = now.getDate();
  if (layout === 'date') {
    label(pad(now.getHours()) + ':' + pad(now.getMinutes()), cx, cy-10, 49);
    label(year + '-' + pad(month+1) + '-' + pad(today), cx, cy+23, 15, theme.accent);
    return;
  }

  if (gesture) {
    const [x,y,endX,endY] = gesture;
    const d = Math.abs(endX-x) >= Math.abs(endY-y) ? endX-x : endY-y;
    offset = Math.abs(d) < 12 ? 0 : Math.max(-1200,Math.min(1200,offset-Math.sign(d)));
  }
  const first = new Date(year,month+offset,1);
  const days = new Date(year,month+offset+1,0).getDate();
  const cols = width/7, rows = Math.ceil((days+first.getDay())/7);
  const step = (height-32)/rows;
  label(first.getFullYear() + '-' + pad(first.getMonth()+1) + (offset ? '' : '-' + pad(today)),cx,10,14);
  const weekdays = language === 'ko' ? [...'일월화수목금토'] : ['Su','Mo','Tu','We','Th','Fr','Sa'];
  weekdays.forEach((day,i) => label(day,(i+.5)*cols,25,9,theme.accent,cols-1));
  for (let day=1;day<=days;day++) {
    const slot = first.getDay()+day-1, x = (slot%7+.5)*cols, y = 32+(Math.floor(slot/7)+.5)*step;
    const selected = offset === 0 && day === today;
    if (selected) {
      canvas.fillStyle = theme.accent;
      canvas.fillRect(Math.round(x-cols/2)+1,Math.round(y-step/2),Math.round(cols)-2,Math.floor(step));
    }
    label(String(day),x,y,Math.min(12,Math.floor(step)-2),selected ? theme.background : theme.text,cols-2);
  }
}
