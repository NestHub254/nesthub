from pathlib import Path
from datetime import date
from PIL import Image, ImageDraw, ImageFilter
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_CENTER, TA_LEFT
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Image as RImage, PageBreak, KeepTogether, Table, TableStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.utils import ImageReader
import os, shutil

ROOT=Path(__file__).resolve().parents[1]
ASSET=ROOT/'docs'/'user-guide-assets'
OUT=ROOT/'frontend'/'public'/'documents'
TEMP=Path(os.environ['TEMP'])
ASSET.mkdir(parents=True,exist_ok=True); OUT.mkdir(parents=True,exist_ok=True)
PURPLE=(119,54,190); BLUE=(45,89,226); INK=(28,43,74); MUTED=(84,100,126); PALE=(242,245,252)

def source(name): return TEMP/name

def annotate(key, filename, marks, redact=None, crop=None):
    dest=ASSET/filename
    if dest.exists(): return dest
    im=Image.open(source(key)).convert('RGB')
    if redact:
        from PIL import ImageFilter
        for box in redact:
            reg=im.crop(box).filter(ImageFilter.GaussianBlur(12)); im.paste(reg,box)
    if crop: im=im.crop(crop)
    d=ImageDraw.Draw(im)
    sx=im.width/ (crop[2]-crop[0] if crop else im.width)
    for x,y,rx,ry,num in marks:
        d.ellipse((x-rx,y-ry,x+rx,y+ry),outline=PURPLE,width=max(4,int(im.width/320)))
        bx=x-rx+3; by=y-ry+3
        rad=max(13,int(im.width/75))
        d.ellipse((bx-rad,by-rad,bx+rad,by+rad),fill=BLUE,outline='white',width=3)
        d.text((bx-5,by-rad+4),str(num),fill='white',stroke_width=0)
    im.thumbnail((1500,1100),Image.Resampling.LANCZOS)
    im.save(dest,optimize=True)
    return dest

# Use the owner supplied live UI captures, anonymizing names in the report view.
imgs={
 'unit':annotate('codex-clipboard-32de39bf-375a-4d7d-a44c-035cf414834c.png','unit-card-annotated.png',[(422,187,58,58,1),(253,442,185,79,2)]),
 'deposit':annotate('codex-clipboard-572560db-e9b4-4dfc-8ec3-79980460d610.png','tenant-deposit-annotated.png',[(1430,53,75,42,1),(770,179,500,55,2)]),
 'report':annotate('codex-clipboard-65832f56-3ccf-4681-951a-00a48a052139.png','owner-reports-annotated.png',[(700,285,650,46,1),(150,460,135,34,2)],redact=[(500,100,1020,144),(520,612,732,890)],crop=(390,20,1880,890)),
 'tools':annotate('codex-clipboard-bd411aea-4d6c-4e8f-b5fc-c044b5b8ac01.png','inspections-visitors-annotated.png',[(270,44,240,47,1),(290,342,280,57,2)]),
}

# Content is shared by the editable Word version and the downloadable PDF.
pages=[
('Using this guide',[
('p','This guide covers the current NestHub web system for tenants, owners, property managers or receptionists, and maintenance staff. Use the headings to jump to the tasks for your role.'),
('h','Before you sign in'),('p','An owner creates the property workspace and staff or tenant accounts. Sign in with the email address and password supplied by the owner. The tenant portal is separate from the owner workspace. Use the Tenant portal link on the NestHub website or the link your property team sent you.'),
('p','NestHub is a browser-based service. You can use it on a phone, tablet or computer. On a phone, the browser may offer an option to add the site to the home screen.'),
('h','Roles at a glance'),('bullet','Owner: sets up the property, units, residents, staff, payment options, and has access to all property reports.'),('bullet','Property manager or receptionist: works with residents, bills, payment references, communications, repairs, utilities and assigned reports. The owner keeps approval rights for certain expenses and account controls.'),('bullet','Maintenance staff: sees assigned repair jobs and updates progress. This role does not see rent balances or owner reports.'),('bullet','Tenant: sees their home, bills, payment instructions, receipts after confirmation, repair requests, community and visitor tools.'),
('note','Menu items and available actions depend on the account role and the property selected at the top of the workspace.'),
]),
('Tenant guide: home and money',[
('h','Check your home'),('num','Sign in to the Tenant portal with your account email and password.'),('num','Home shows the property team updates and any balance or repair items needing attention.'),('num','Open My home to see your assigned unit, monthly rent and tenancy dates. If the property or unit is missing, ask the owner or property manager to connect your account.'),
('h','Review a bill or deposit'),('num','Open Money & deposits. Bills show their description, amount, due date and status.'),('num','Choose Payments & receipts to view payment submissions and confirmed receipts. A PDF receipt appears after management confirms a payment.'),('num','Open Deposits to check the deposit record and any move-out settlement information available for your tenancy.'),
('image','deposit','Tenant deposit record. The highlighted areas show the holding status and the recorded amount.'),
('note','A payment reference submission is a request for review. It does not itself transfer money or reduce your balance. Keep your M-Pesa or bank confirmation until the property team confirms the payment.'),
]),
('Tenant guide: pay a bill',[
('h','Pay using the property instructions'),('num','Open Money & deposits, choose the bill, then select Pay now.'),('num','Choose one of the payment methods configured by the property team. Depending on the property, this may show a payment number or provide an M-Pesa STK prompt.'),('num','For a manual M-Pesa or bank transfer, enter the amount and date, then enter the payment reference. You may paste the bank or M-Pesa confirmation message and select Find payment details. Check the extracted fields before submitting.'),('num','Review and submit. Management checks manual references. Your balance changes and the final PDF receipt appears after confirmation.'),
('h','If an STK prompt is available'),('p','Enter the phone number that should receive the prompt. Approve the request on your phone. Never enter or share your M-Pesa PIN in NestHub. If a payment prompt is not offered, use the displayed payment instructions or contact the property team.'),
('note','If the property has no payment method configured, ask management to add one. NestHub does not hold rent funds. A manual reference entry is not proof that money reached the property account.'),
]),
('Tenant guide: repairs, notices and visitors',[
('h','Report and follow a repair'),('num','Open My repairs and select Report a problem.'),('num','Describe the issue, select the relevant urgency, and attach a photo if it helps explain the problem. On a phone, the photo chooser can offer the camera.'),('num','Submit the request. Follow its status in the repair board. Management or maintenance staff may add progress notes or photos. A completed job may be sent for your review.'),
('h','Community and building messages'),('p','Open Community to read or send property conversations. Check Home for building notices posted by the management team. For urgent safety issues, contact the property team directly and use local emergency services where needed.'),
('h','Visitor PINs and inspections'),('p','Open Inspections & visitors to create a time-limited visitor PIN, or to review and sign an inspection that management sent you. Share a visitor PIN only with the intended visitor. The gate team verifies the PIN.'),
('image','tools','Management inspection and gate pass verification screens. Tenants create visitor PINs and sign inspections from their portal.'),
('h','Give notice before moving out'),('p','Use the move-out notice action in My home when available. The property team reviews the notice and coordinates the inspection and deposit settlement. Sending notice does not itself end the tenancy or approve a refund.'),
]),
('Owner guide: set up a property',[
('h','Create the workspace'),('num','Sign in to the owner workspace and choose Add property.'),('num','Enter the property name, location and address, then select whether it is owner-managed or managed by an agency. Complete the ownership or agency details requested by the form.'),('num','Add units or rooms. Enter each unit number, type, floor and monthly rent. Choose a main photo for the unit when you have one, and add further property or room photos from Units & homes.'),('num','Use the property selector in the top bar to switch between properties.'),
('image','unit','A unit card surfaces its photo, status, room type and rent. Open the card to view more detail and its photo gallery.'),
('h','Add residents and staff'),('p','Open Tenants and move a resident into a vacant unit. Enter their account details, rent and tenancy dates, then share the login instructions securely. Open Staff to create a property manager or maintenance account. Do not share one login across staff members.'),
('h','Set up payment methods'),('p','Open Settings or Integrations for the selected property. Configure only the methods your property supports. Manual instructions can include M-Pesa Paybill, Till, Pochi or bank details. Where Safaricom STK collection is configured, enter the provider details requested by the integration form and choose the correct environment. Test sandbox settings before enabling live collections.'),
('note','Payment methods are property-scoped. They are shown to tenants only when configured for that property. Keep API secrets private and never paste provider keys into a public message or tenant-facing field.'),
]),
('Owner and manager guide: money and operations',[
('h','Manage bills and incoming payments'),('p','Money & bills contains balances, payment submissions, deposits and building expenses. Filter lists by search, status and type to find an item. Use Add bill for a utility or other charge. Review each manual payment against the M-Pesa or bank account before confirming it. Only confirmed payments create final receipts.'),
('h','Utilities and meter readings'),('p','Open Inspections & visitors or the resident tools area. Management can create a fixed monthly utility rule or a metered rule for an occupied unit. For a metered bill, record the previous and current readings and attach the meter photo. Check the reading and amount before saving the bill.'),
('h','Inspection and deposit workflow'),('p','Send a move-in or move-out checklist to the resident with condition notes and photos. The resident can review and sign it in their portal. After move-out, record the proposed deposit settlement and deductions with evidence. The report shows recorded deposit data; a billed deposit is not the same as a confirmed deposit received.'),
('h','Assign repairs and communicate'),('p','In Repairs, assign a job to maintenance staff and update progress. The repair board follows Reported, Assigned, In progress, Awaiting verification, Verified and Completed statuses. Use Communications for resident email or SMS when the relevant provider is configured. Use Team chat for staff coordination.'),
('image','tools','Inspection setup and visitor verification are available under resident tools. The tenant portal also includes visitor PIN creation.'),
]),
('Reports guide',[
('h','Choose and filter a report'),('num','Open Reports and select a category: Financial & accounting, Occupancy & leases, Operations & maintenance, or Security & audit.'),('num','Choose a report from the horizontal report tabs. Set the report month. Use Search this report and the status filter to narrow the rows.'),('num','Select Export PDF to open the browser print dialog, then choose Save as PDF. Select Export CSV / Excel for a spreadsheet file.'),
('image','report','Reports are grouped by category. The horizontal report tabs select the specific report; the table below contains the exportable rows.'),
('h','Reports available'),('bullet','Financial: Rent roll, aged receivables, collection ledger, utility billing, expenses and maintenance spend, security deposit liability, owner remittance estimate, eTIMS BII export and tenant statement.'),('bullet','Occupancy and leases: vacancy and turnover, lease expiry and renewals, and move-in or move-out activity.'),('bullet','Operations: maintenance tickets and SLA, staff activity.'),('bullet','Security and audit: audit trail.'),
('h','Understand report limits'),('p','Some reports depend on information entered in the property. The vacancy report does not calculate vacancy duration or lost rent where those dates are not stored. Owner remittance is an estimate and does not send a payout. The eTIMS BII export is a CSV draft, not a direct KRA submission. Confirm its current format and tax requirements before filing.'),
]),
('Property manager and maintenance guide',[
('h','Property manager or receptionist'),('p','Use the property selector to check you are working in the right building. Review tenant accounts, payment references and receipts, utility bills, expenses, notices, repair assignments and the reports available to your role. Managers can raise expenses for owner review; the owner approves or rejects them. Only confirm a payment after checking the actual funds received.'),('p','Owners can see all report types. Managers can see the operational reports available to their role; owner remittance and eTIMS exports are not shown to managers. Maintenance accounts do not have the Reports menu.'),
('image','report','Use report categories, search, status filters and exports to respond to common owner requests.'),
('h','Maintenance staff'),('num','Open Repairs and review jobs assigned to you.'),('num','Open a job, read the resident description and evidence, and update the status or progress note.'),('num','Add a work photo or completion evidence when requested. If the workflow sends the job for verification, wait for the property team or tenant to review it.'),
('p','Maintenance accounts are limited to assigned operational work. They cannot see rent balances, approve expenses, or open owner reports.'),
]),
('Troubleshooting and safe use',[
('h','Property or unit is missing'),('p','Refresh once, check the property selector, and confirm you are signed into the account supplied by the property team. A tenant should ask management to link their login to an active property and unit.'),
('h','Payment still says pending'),('p','A submitted reference waits for management review. Keep the original confirmation message. Contact the property team with the amount, date and reference if it remains pending.'),
('h','Cannot sign in'),('p','Check the email spelling and password. Use the account recovery option if it is available for your account. If the reset email does not arrive, contact the owner or property manager to verify the account email and access.'),
('h','Photos do not upload'),('p','Use a supported image format, check the file-size hint beside the upload field, and retry on a stable connection. On mobile, select the camera option if your browser offers it.'),
('h','Security basics'),('bullet','Use your own account and sign out on shared devices.'),('bullet','Never share your password, one-time codes or M-Pesa PIN.'),('bullet','Owners should remove staff who no longer work on the property and review payment and activity records regularly.'),('bullet','Contact the property owner or manager for property data corrections. Contact NestHub support for app access issues through the official website.'),
('note','This guide describes the NestHub version available at publication. Payment options and menus depend on the property configuration and your role.'),
])]

# DOCX helpers

def set_cell_shading(cell, fill):
    tcPr=cell._tc.get_or_add_tcPr(); shd=OxmlElement('w:shd'); shd.set(qn('w:fill'),fill); tcPr.append(shd)
def set_cell_margins(cell,top=120,start=140,bottom=120,end=140):
    tc=cell._tc; tcPr=tc.get_or_add_tcPr(); m=OxmlElement('w:tcMar')
    for tag,val in [('top',top),('start',start),('bottom',bottom),('end',end)]:
        node=OxmlElement('w:'+tag); node.set(qn('w:w'),str(val)); node.set(qn('w:type'),'dxa'); m.append(node)
    tcPr.append(m)
def set_run(run,size=12,bold=False,color=INK,italic=False):
    run.font.name='Times New Roman'; run._element.rPr.rFonts.set(qn('w:eastAsia'),'Times New Roman'); run.font.size=Pt(size); run.bold=bold; run.italic=italic; run.font.color.rgb=RGBColor(*color)
def add_field(p,field):
    r=p.add_run(); begin=OxmlElement('w:fldChar'); begin.set(qn('w:fldCharType'),'begin'); instr=OxmlElement('w:instrText'); instr.set(qn('xml:space'),'preserve'); instr.text=field; sep=OxmlElement('w:fldChar'); sep.set(qn('w:fldCharType'),'separate'); text=OxmlElement('w:t'); text.text='1'; end=OxmlElement('w:fldChar'); end.set(qn('w:fldCharType'),'end'); r._r.extend([begin,instr,sep,text,end]); set_run(r,12,False,MUTED)
def add_doc_text(doc,text,kind='p',num=None):
    p=doc.add_paragraph(); p.paragraph_format.space_after=Pt(6); p.paragraph_format.line_spacing=1.08
    if kind=='h': p.paragraph_format.space_before=Pt(8); p.paragraph_format.keep_with_next=True
    if kind in ('bullet','num'): p.paragraph_format.left_indent=Inches(.25); p.paragraph_format.first_line_indent=Inches(-.18)
    if kind=='note':
        t=doc.add_table(rows=1,cols=1); t.alignment=WD_TABLE_ALIGNMENT.CENTER; c=t.cell(0,0); set_cell_shading(c,'EEF2FF'); set_cell_margins(c)
        pp=c.paragraphs[0]; pp.paragraph_format.space_after=Pt(2); rr=pp.add_run('NOTE  '); set_run(rr,12,True,BLUE); rr=pp.add_run(text); set_run(rr); doc.add_paragraph().paragraph_format.space_after=Pt(2); return
    prefix='•  ' if kind=='bullet' else ((str(num or 1)+'.  ') if kind=='num' else '')
    r=p.add_run(prefix+text); set_run(r,12,kind=='h',BLUE if kind=='h' else INK)
def build_docx():
    d=Document(); sec=d.sections[0]; sec.page_width=Inches(8.27); sec.page_height=Inches(11.69); sec.top_margin=Inches(.8); sec.bottom_margin=Inches(.75); sec.left_margin=Inches(.78); sec.right_margin=Inches(.78); sec.header_distance=Inches(.35); sec.footer_distance=Inches(.35)
    normal=d.styles['Normal']; normal.font.name='Times New Roman'; normal._element.rPr.rFonts.set(qn('w:eastAsia'),'Times New Roman'); normal.font.size=Pt(12); normal.font.color.rgb=RGBColor(*INK)
    for stylename in ('Title','Heading 1','Heading 2','Heading 3'):
        st=d.styles[stylename]; st.font.name='Times New Roman'; st._element.rPr.rFonts.set(qn('w:eastAsia'),'Times New Roman'); st.font.size=Pt(12)
    hp=sec.header.paragraphs[0]; hp.alignment=WD_ALIGN_PARAGRAPH.LEFT
    logo=hp.add_run(); logo.add_picture(str(ROOT/'frontend'/'public'/'brand'/'owner-192.png'),width=Inches(.28)); r=hp.add_run('  NestHub  |  USER GUIDE'); set_run(r,12,True,BLUE)
    hp.paragraph_format.bottom_border=None
    ft=sec.footer.paragraphs[0]; ft.paragraph_format.space_before=Pt(5)
    t=sec.footer.add_table(rows=1,cols=2,width=Inches(6.7)); t.alignment=WD_TABLE_ALIGNMENT.CENTER; t.autofit=False; t.columns[0].width=Inches(5.4); t.columns[1].width=Inches(1.3)
    left,right=t.rows[0].cells; left.width=Inches(5.4); right.width=Inches(1.3)
    for c in (left,right): set_cell_margins(c,top=80,bottom=50,start=0,end=0); c.vertical_alignment=WD_CELL_VERTICAL_ALIGNMENT.CENTER
    p=left.paragraphs[0]; p.paragraph_format.space_after=Pt(0)
    for txt,col,bold in [('Nest',(119,54,190),True),('Hub',(45,89,226),True),(' Property Management · © 2026',MUTED,False)]: set_run(p.add_run(txt),12,bold,col)
    p=right.paragraphs[0]; p.alignment=WD_ALIGN_PARAGRAPH.RIGHT; p.paragraph_format.space_after=Pt(0); set_run(p.add_run('Version 1.0'),12,True,MUTED)
    # Cover page
    p=d.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER; p.paragraph_format.space_before=Pt(90); p.add_run().add_picture(str(ROOT/'frontend'/'public'/'brand'/'owner-512.png'),width=Inches(1.15))
    p=d.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER; p.paragraph_format.space_before=Pt(22); set_run(p.add_run('Nest'),12,True,(119,54,190)); set_run(p.add_run('Hub'),12,True,(45,89,226))
    p=d.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER; p.paragraph_format.space_before=Pt(26); set_run(p.add_run('USER GUIDE'),12,True,INK)
    p=d.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER; p.paragraph_format.space_before=Pt(12); set_run(p.add_run('A practical guide for residents and property teams'),12,False,MUTED)
    p=d.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER; p.paragraph_format.space_before=Pt(32); set_run(p.add_run('TENANTS  ·  OWNERS  ·  PROPERTY MANAGERS  ·  MAINTENANCE'),12,True,BLUE)
    p=d.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER; p.paragraph_format.space_before=Pt(180); set_run(p.add_run('Version 1.0  |  2026'),12,False,MUTED)
    p=d.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER; set_run(p.add_run('nesthub.sionaglobal.com'),12,False,MUTED)
    d.add_page_break()
    for title,items in pages:
        p=d.add_paragraph(); p.paragraph_format.space_after=Pt(10); set_run(p.add_run(title.upper()),12,True,BLUE)
        step_no=0
        for item in items:
            kind=item[0]
            if kind=='image':
                key,caption=item[1],item[2]; img=imgs[key]
                p=d.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER; p.paragraph_format.space_before=Pt(4); p.paragraph_format.space_after=Pt(2)
                p.add_run().add_picture(str(img),width=Inches(6.5 if key=='report' else (6.3 if key in ('tools','deposit') else 3.3)))
                cp=d.add_paragraph(); cp.alignment=WD_ALIGN_PARAGRAPH.CENTER; cp.paragraph_format.space_after=Pt(8); set_run(cp.add_run(caption),12,False,MUTED,True)
            else:
                if kind=='num': step_no+=1
                add_doc_text(d,item[1],kind,step_no)
        d.add_page_break()
    p=d.paragraphs[-1]
    if p.text=='': p._element.getparent().remove(p._element)
    path=OUT/'nesthub-user-guide.docx'; d.save(path); return path

# PDF styles and header/footer
fontdir=Path('C:/Windows/Fonts'); pdfmetrics.registerFont(TTFont('TimesNewRoman',str(fontdir/'times.ttf'))); pdfmetrics.registerFont(TTFont('TimesNewRoman-Bold',str(fontdir/'timesbd.ttf'))); pdfmetrics.registerFont(TTFont('TimesNewRoman-Italic',str(fontdir/'timesi.ttf')))
styles=getSampleStyleSheet(); styles.add(ParagraphStyle(name='BodyTNR',fontName='TimesNewRoman',fontSize=12,leading=15.5,textColor=colors.HexColor('#1C2B4A'),spaceAfter=7)); styles.add(ParagraphStyle(name='HeadTNR',fontName='TimesNewRoman-Bold',fontSize=12,leading=15,textColor=colors.HexColor('#2D59E2'),spaceBefore=8,spaceAfter=4,keepWithNext=True)); styles.add(ParagraphStyle(name='CoverTNR',fontName='TimesNewRoman-Bold',fontSize=12,leading=18,alignment=TA_CENTER,textColor=colors.HexColor('#1C2B4A'))); styles.add(ParagraphStyle(name='CenterTNR',fontName='TimesNewRoman',fontSize=12,leading=16,alignment=TA_CENTER,textColor=colors.HexColor('#54647E'))); styles.add(ParagraphStyle(name='SmallTNR',fontName='TimesNewRoman-Italic',fontSize=12,leading=15,alignment=TA_CENTER,textColor=colors.HexColor('#54647E'),spaceAfter=8)); styles.add(ParagraphStyle(name='NoteTNR',fontName='TimesNewRoman',fontSize=12,leading=15,textColor=colors.HexColor('#1C2B4A'),backColor=colors.HexColor('#EEF2FF'),borderPadding=8,spaceBefore=5,spaceAfter=9))

def onpage(canvas,doc):
    canvas.saveState(); w,h=A4
    canvas.setStrokeColor(colors.HexColor('#D8DDF0')); canvas.setLineWidth(.6); canvas.line(18*mm,h-17*mm,w-18*mm,h-17*mm)
    canvas.drawImage(str(ROOT/'frontend'/'public'/'brand'/'owner-192.png'),18*mm,h-15.8*mm,width=6*mm,height=6*mm,mask='auto')
    canvas.setFont('TimesNewRoman-Bold',12); canvas.setFillColor(colors.HexColor('#2D59E2')); canvas.drawString(27*mm,h-13.6*mm,'NestHub | USER GUIDE')
    canvas.setStrokeColor(colors.HexColor('#D8DDF0')); canvas.line(18*mm,15*mm,w-18*mm,15*mm)
    canvas.setFont('TimesNewRoman-Bold',12); canvas.setFillColor(colors.HexColor('#7736BE')); canvas.drawString(18*mm,9.5*mm,'Nest')
    canvas.setFillColor(colors.HexColor('#2D59E2')); canvas.drawString(28*mm,9.5*mm,'Hub')
    canvas.setFont('TimesNewRoman',12); canvas.setFillColor(colors.HexColor('#54647E')); canvas.drawString(40*mm,9.5*mm,'Property Management · © 2026')
    canvas.setFont('TimesNewRoman-Bold',12); canvas.drawRightString(w-18*mm,9.5*mm,'Version 1.0')
    canvas.restoreState()

def markup(text):
    import xml.sax.saxutils as sax
    return sax.escape(text).replace('\n','<br/>')
def build_pdf():
    path=OUT/'nesthub-user-guide.pdf'
    doc=SimpleDocTemplate(str(path),pagesize=A4,rightMargin=18*mm,leftMargin=18*mm,topMargin=24*mm,bottomMargin=22*mm,title='NestHub User Guide',author='NestHub Property Management')
    story=[]
    story += [Spacer(1,38*mm),RImage(str(ROOT/'frontend'/'public'/'brand'/'owner-512.png'),width=28*mm,height=28*mm),Spacer(1,8*mm),Paragraph('<font color="#7736BE">Nest</font><font color="#2D59E2">Hub</font>',styles['CoverTNR']),Spacer(1,10*mm),Paragraph('USER GUIDE',styles['CoverTNR']),Spacer(1,6*mm),Paragraph('A practical guide for residents and property teams',styles['CenterTNR']),Spacer(1,10*mm),Paragraph('TENANTS  ·  OWNERS  ·  PROPERTY MANAGERS  ·  MAINTENANCE',styles['CenterTNR']),Spacer(1,47*mm),Paragraph('Version 1.0  |  2026',styles['CenterTNR']),Spacer(1,5*mm),Paragraph('nesthub.sionaglobal.com',styles['CenterTNR']),PageBreak()]
    for title,items in pages:
        story.append(Paragraph(markup(title.upper()),styles['HeadTNR'])); story.append(Spacer(1,3))
        step_no=0
        for item in items:
            kind=item[0]
            if kind=='image':
                key,caption=item[1],item[2]; im=Image.open(imgs[key]); iw,ih=im.size; maxw=174*mm; maxh=88*mm if key in ('report','tools') else 95*mm
                ratio=min(maxw/iw,maxh/ih); story.append(Spacer(1,2)); story.append(RImage(str(imgs[key]),width=iw*ratio,height=ih*ratio)); story.append(Paragraph(markup(caption),styles['SmallTNR']))
            elif kind=='h': story.append(Paragraph(markup(item[1]),styles['HeadTNR']))
            elif kind=='note': story.append(Paragraph('<b>NOTE</b>  '+markup(item[1]),styles['NoteTNR']))
            elif kind=='bullet': story.append(Paragraph('•  '+markup(item[1]),styles['BodyTNR']))
            elif kind=='num':
                step_no+=1
                story.append(Paragraph(str(step_no)+'.  '+markup(item[1]),styles['BodyTNR']))
            else: story.append(Paragraph(markup(item[1]),styles['BodyTNR']))
        story.append(PageBreak())
    doc.build(story,onFirstPage=onpage,onLaterPages=onpage)
    return path

if __name__=='__main__':
    print(build_docx())
    print(build_pdf())
