/* ============================================================
   SETU — Dataset
   In a production build these records would be served by
   Google Sheets + Apps Script. For a self-contained demo they
   live here and user data is persisted in localStorage.
   ============================================================ */

const SETU_DISTRICTS = [
  "Bagalkot","Ballari","Belagavi","Bengaluru Urban","Bengaluru Rural","Bidar",
  "Chamarajanagar","Chikkaballapur","Chikkamagaluru","Chitradurga","Dakshina Kannada",
  "Davanagere","Dharwad","Gadag","Hassan","Haveri","Kalaburagi","Kolar","Koppal",
  "Mandya","Mysuru","Raichur","Ramanagara","Shivamogga","Tumakuru","Udupi",
  "Uttara Kannada","Vijayapura","Yadgir"
];

/* ---------- SHGs & NGOs (sample active organisations) ---------- */
const SETU_ORGS = {
  shg: {
    "Bengaluru Urban": [
      { name: "Sampada Mahila Sangha", about: "Women's self-help group running micro-savings, tailoring units and a monthly loan pool for members in the eastern wards.", contact: "+91 98860 11223", email: "sampada.shg@gmail.com" },
      { name: "Namma Shakti SHG Federation", about: "Federation of 40 women's groups offering skill training, bank linkage and ration-support guidance.", contact: "+91 99000 45612", email: "nammashakti@gmail.com" }
    ],
    "Mysuru": [
      { name: "Chamundi Mahila Okkuta", about: "Rural women's SHG focused on dairy micro-enterprise and government scheme enrolment camps.", contact: "+91 94480 33445", email: "chamundi.okkuta@gmail.com" }
    ],
    "Kalaburagi": [
      { name: "Jyothi Grameena SHG", about: "Farm-labour women's group running a seed bank and helping members apply for BPL and Gruha Lakshmi.", contact: "+91 90080 77889", email: "jyothi.grameena@gmail.com" }
    ],
    "Dakshina Kannada": [
      { name: "Kadike Women's Collective", about: "Coastal SHG supporting fisher-women with micro-credit and documentation drives.", contact: "+91 97410 22556", email: "kadike.collective@gmail.com" }
    ]
  },
  ngo: {
    "Bengaluru Urban": [
      { name: "Parihar Trust", about: "Works on legal aid, worker rights awareness and helping migrant families access welfare schemes.", contact: "+91 80 2345 6789", email: "help@parihar.org" },
      { name: "Vidya Poshak Foundation", about: "Education NGO guiding first-generation learners through scholarship applications (SSP, NSP).", contact: "+91 98455 00112", email: "contact@vidyaposhak.org" }
    ],
    "Mysuru": [
      { name: "Grama Vikas Society", about: "Rural development NGO running document-facilitation camps for Aadhaar, caste and income certificates.", contact: "+91 821 244 1100", email: "info@gramavikas.org" }
    ],
    "Belagavi": [
      { name: "Shramik Seva Kendra", about: "Supports unorganised-sector workers with ESI/PF registration and wage-dispute help.", contact: "+91 831 242 3344", email: "shramikseva@gmail.com" }
    ],
    "Kalaburagi": [
      { name: "Navajeevana NGO", about: "Anti-bonded-labour NGO rescuing and rehabilitating workers, with a free rights helpline.", contact: "+91 847 222 6677", email: "navajeevana.ngo@gmail.com" }
    ],
    "Dakshina Kannada": [
      { name: "Prajna Counselling Centre", about: "Offers livelihood support, counselling and welfare-scheme navigation for coastal families.", contact: "+91 824 221 8899", email: "prajna.dk@gmail.com" }
    ]
  }
};

/* ---------- Scholarships ---------- */
const SETU_SCHOLARSHIPS = [
  {
    id: "ssp",
    name: "SSP — State Scholarship Portal",
    who: "Karnataka students (SC / ST / OBC / Minority / General) studying in the state.",
    brief: "Karnataka's single window for post-matric and pre-matric scholarships funded by the state's social welfare, backward classes and minority departments.",
    link: "https://ssp.postmatric.karnataka.gov.in/",
    docs: ["Aadhar card", "Income certificate", "Caste certificate", "Previous marks card", "Bank passbook", "Fee receipt", "SSLC marks card"]
  },
  {
    id: "nsp",
    name: "NSP — National Scholarship Portal",
    who: "Students across India from minority, SC/ST/OBC and economically weaker families.",
    brief: "The Government of India's central portal hosting pre-matric, post-matric and merit-cum-means scholarships from multiple central ministries.",
    link: "https://scholarships.gov.in/",
    docs: ["Aadhar card", "Income certificate", "Caste certificate", "Domicile certificate", "Bank passbook", "Previous marks card", "Passport size photo"]
  },
  {
    id: "spdc",
    name: "SPDC — Scholarship Programme for Diaspora Children",
    who: "Children of NRIs / PIOs / OCIs pursuing undergraduate studies in India.",
    brief: "A Ministry of External Affairs scheme offering financial assistance to meritorious children of the Indian diaspora for undergraduate courses.",
    link: "https://www.spdcindia.gov.in/",
    docs: ["Aadhar card", "NRI certificate", "Passport copy", "Previous marks card", "Admission letter", "Bank passbook"]
  },
  {
    id: "ksou",
    name: "KSOU — Karnataka State Open University",
    who: "Transgender students — free education, plus open-learning degrees for all.",
    brief: "KSOU offers fee-free education for transgender students and flexible distance-learning programmes, lowering barriers for learners who cannot attend regular college.",
    link: "https://ksoumysuru.ac.in/",
    docs: ["Aadhar card", "Unique disability ID", "Previous marks card", "Passport size photo", "Transgender ID card"]
  }
];

/* ---------- Schemes ---------- */
const SETU_SCHEMES = [
  {
    id: "bpl",
    name: "BPL Card",
    who: "Families living Below the Poverty Line as per state income norms.",
    brief: "The Below Poverty Line card is the gateway document for most subsidised food, fuel and welfare benefits in Karnataka.",
    link: "https://ahara.kar.nic.in/",
    benefits: ["Subsidised rice, wheat and essentials via PDS", "Priority access to housing and health schemes", "Required for many scholarships and subsidies"],
    how: ["Visit your nearest Taluk / Ration office or the Ahara Karnataka portal.", "Fill the BPL application and attach income proof, Aadhaar and address proof.", "Biometric / family verification is done by the local officer.", "Card is issued and linked to your ration entitlement."],
    budgetNote: "A BPL card cuts monthly grocery spend sharply — in a household budget, move the ~₹1,200–₹1,800 you'd spend on rice/wheat into savings or school costs."
  },
  {
    id: "ration",
    name: "Ration Card (PHH / APL)",
    who: "All resident households of Karnataka.",
    brief: "An official household identity and entitlement document used to draw subsidised food grains and as address/identity proof.",
    link: "https://ahara.kar.nic.in/",
    benefits: ["Monthly subsidised food grains", "Accepted as address & identity proof", "Links the family to PDS and welfare schemes"],
    how: ["Register on the Ahara Karnataka portal or at the Taluk office.", "Submit family details, Aadhaar of all members and address proof.", "Verification by the food inspector.", "Collect the card or download the e-ration card."],
    budgetNote: "List your ration entitlement as 'income in kind'. Track the market value you save each month and redirect it to a goal (e.g. a child's fees)."
  },
  {
    id: "gruhajyoti",
    name: "Gruha Jyoti",
    who: "Domestic electricity consumers in Karnataka.",
    brief: "Provides free electricity up to 200 units per month for eligible households, based on average past consumption.",
    link: "https://sevasindhugs.karnataka.gov.in/",
    benefits: ["Up to 200 free units of electricity per month", "Reduces a fixed monthly household cost", "Applies to the registered domestic connection"],
    how: ["Apply on Seva Sindhu (Gruha Jyoti) with your electricity account number.", "Enter consumer details and Aadhaar.", "Eligibility is checked against your average annual consumption.", "Free units are adjusted automatically in your bill."],
    budgetNote: "If your bill was ~₹600/month, Gruha Jyoti can bring it near zero. In your budget, reassign that ₹600 to an emergency fund line."
  },
  {
    id: "gruhalakshmi",
    name: "Gruha Lakshmi",
    who: "Woman head of the family (as named in the ration card).",
    brief: "A monthly cash transfer of ₹2,000 to the woman head of each eligible household to strengthen family financial security.",
    link: "https://sevasindhugs.karnataka.gov.in/",
    benefits: ["₹2,000 per month to the woman head of family", "Direct bank transfer (DBT)", "Supports household essentials and savings"],
    how: ["Apply on Seva Sindhu (Gruha Lakshmi) or at a Gram-One / Bangalore-One centre.", "Provide ration card, Aadhaar and the woman head's bank details.", "Aadhaar–bank linkage is verified.", "₹2,000 is credited monthly to the linked account."],
    budgetNote: "Treat the ₹2,000 as a dedicated line: e.g. ₹800 essentials, ₹700 school/health, ₹500 savings. A fixed split keeps the benefit from being absorbed into daily spending."
  }
];

/* ---------- Jobs ---------- */
const SETU_JOBS = [
  {
    id: "j1", role: "Construction Workers", count: 25, location: "Bengaluru — Whitefield site",
    pay: "₹650 / day", type: "Group",
    details: "Reinforced-concrete residential project. General masonry, shuttering and helper work.",
    conditions: "8-hour shifts, drinking water and shaded rest area provided. Safety helmet and gloves supplied. Weekly payment every Saturday.",
    employer: { name: "Sri Venkateshwara Constructions", contact: "+91 98801 23456", email: "svc.sitehr@gmail.com", address: "Whitefield Main Rd, Bengaluru" }
  },
  {
    id: "j2", role: "Sweepers / Housekeeping", count: 8, location: "Mysuru — Hospital campus",
    pay: "₹14,000 / month", type: "Group",
    details: "Cleaning and sanitation staff for a multi-speciality hospital. Shift-based.",
    conditions: "Rotational shifts, PF & ESI provided, uniform and gloves supplied, one weekly off.",
    employer: { name: "CleanCare Facility Services", contact: "+91 97410 55667", email: "hr@cleancare.in", address: "Hebbal Ring Rd, Mysuru" }
  },
  {
    id: "j3", role: "Farm Labour", count: 15, location: "Mandya — Sugarcane fields",
    pay: "₹500 / day", type: "Group",
    details: "Seasonal harvesting and loading work during cane season.",
    conditions: "Daylight hours, transport from pickup point provided, daily cash payment.",
    employer: { name: "Cauvery Farmers Cooperative", contact: "+91 94480 88990", email: "cauvery.coop@gmail.com", address: "Maddur Taluk, Mandya" }
  },
  {
    id: "j4", role: "Security Guard", count: 1, location: "Bengaluru — Apartment complex",
    pay: "₹16,500 / month", type: "Individual",
    details: "Night-shift security guard for a gated residential community. Gate register and CCTV monitoring.",
    conditions: "12-hour night shift, seating and rest provided, ESI covered, uniform given.",
    employer: { name: "Guardian Security Services", contact: "+91 99860 33221", email: "jobs@guardiansec.in", address: "HSR Layout, Bengaluru" }
  },
  {
    id: "j5", role: "Delivery Rider", count: 1, location: "Hubballi — City zone",
    pay: "₹18,000 / month + incentives", type: "Individual",
    details: "Last-mile parcel delivery. Own two-wheeler preferred; fuel allowance provided.",
    conditions: "Flexible 9-hour window, fuel allowance, accident insurance cover.",
    employer: { name: "QuickMove Logistics", contact: "+91 90360 44556", email: "ride@quickmove.in", address: "Gokul Rd, Hubballi" }
  },
  {
    id: "j6", role: "Domestic Help / Cook", count: 1, location: "Mangaluru — Private residence",
    pay: "₹12,000 / month", type: "Individual",
    details: "Daily cooking and basic housekeeping for a family of four. Morning and evening slots.",
    conditions: "Fixed hours, one weekly off, meals provided, respectful workplace agreement.",
    employer: { name: "Mrs. Shalini Rao (household)", contact: "+91 97430 11009", email: "shalini.rao.home@gmail.com", address: "Kadri, Mangaluru" }
  }
];

/* ---------- Rights (sourced from the Constitution of India & labour laws) ---------- */
const SETU_RIGHTS = [
  {
    id: "forced",
    title: "Freedom from forced & bonded labour",
    source: "Constitution of India — Article 23; Bonded Labour System (Abolition) Act, 1976",
    plain: "No one can force you to work against your will or make you work to pay off a debt. Bonded labour is a crime. You are free to leave an employer who traps you with loans or withholds your documents."
  },
  {
    id: "child",
    title: "Protection against child labour",
    source: "Constitution of India — Article 24; Child Labour (Prohibition & Regulation) Act, 1986 (amended 2016)",
    plain: "Children below 14 cannot be employed in any work, and those aged 14–18 cannot do hazardous work. If you see a child working in a factory, mine or risky job, it is illegal."
  },
  {
    id: "pay",
    title: "Right to fair and timely pay",
    source: "Minimum Wages Act, 1948; Payment of Wages Act, 1936; Code on Wages, 2019",
    plain: "You must be paid at least the government-fixed minimum wage for your job and district. Wages must be paid on time — by the 7th or 10th of the next month — and employers cannot make unfair deductions."
  },
  {
    id: "equal",
    title: "Equal pay for equal work",
    source: "Constitution of India — Article 39(d); Equal Remuneration Act, 1976",
    plain: "Men and women must be paid the same wage for the same work. An employer cannot pay you less because of your gender."
  },
  {
    id: "hours",
    title: "Working hours, rest and overtime",
    source: "Factories Act, 1948 (Sec. 51, 54, 59); Occupational Safety, Health & Working Conditions Code, 2020",
    plain: "A normal working day is up to 9 hours and a week up to 48 hours. You are entitled to a weekly day off and rest breaks. Any work beyond the limit is overtime and must be paid at double the normal rate."
  },
  {
    id: "safety",
    title: "Right to safe working conditions",
    source: "Factories Act, 1948; Occupational Safety, Health & Working Conditions Code, 2020",
    plain: "Your workplace must be safe — with clean drinking water, toilets, ventilation and safety equipment. If the work is dangerous, the employer must provide protective gear free of cost."
  },
  {
    id: "union",
    title: "Right to form and join unions",
    source: "Constitution of India — Article 19(1)(c); Trade Unions Act, 1926",
    plain: "You have the right to join together with other workers to form a union and bargain collectively for better wages and conditions. You cannot be punished simply for being a union member."
  },
  {
    id: "maternity",
    title: "Maternity benefits",
    source: "Maternity Benefit Act, 1961 (amended 2017)",
    plain: "A woman worker is entitled to 26 weeks of paid maternity leave for the first two children. She cannot be dismissed for taking this leave, and her job must be kept for her."
  },
  {
    id: "social",
    title: "Social security — PF, ESI & gratuity",
    source: "EPF Act, 1952; ESI Act, 1948; Payment of Gratuity Act, 1972; Code on Social Security, 2020",
    plain: "If you work in an eligible establishment you are entitled to Provident Fund savings, ESI medical cover, and gratuity after 5 years of service. These are your money and benefits, not favours from the employer."
  },
  {
    id: "migrant",
    title: "Rights of inter-state migrant workers",
    source: "Inter-State Migrant Workmen Act, 1979; Code on Social Security, 2020 (e-Shram)",
    plain: "If you move to another state for work you are entitled to displacement and journey allowances, proper wages and the same facilities as local workers. Registering on e-Shram gives you access to welfare benefits."
  },
  {
    id: "life",
    title: "Right to livelihood & dignity",
    source: "Constitution of India — Article 21 (as interpreted by the Supreme Court)",
    plain: "The right to life includes the right to earn a livelihood with dignity. You cannot be deprived of your means of living through unfair or arbitrary action."
  }
];

/* official documents a user can own */
const SETU_DOCS = [
  "Income certificate","Caste certificate","Aadhar card","PAN card","BPL card",
  "Ration card","Domicile certificate","NRI certificate","Unique disability ID"
];

/* expose globally */
window.SETU = {
  districts: SETU_DISTRICTS,
  orgs: SETU_ORGS,
  scholarships: SETU_SCHOLARSHIPS,
  schemes: SETU_SCHEMES,
  jobs: SETU_JOBS,
  rights: SETU_RIGHTS,
  docs: SETU_DOCS
};
