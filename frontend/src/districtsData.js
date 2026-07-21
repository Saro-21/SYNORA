export const TN_DISTRICTS_MAP = [
  {name:"Chennai",cx:260,cy:52,path:"M245,40 L270,38 L275,55 L265,68 L248,65 L240,50 Z"},
  {name:"Tiruvallur",cx:220,cy:45,path:"M195,30 L245,28 L248,50 L240,58 L195,55 Z"},
  {name:"Kanchipuram",cx:230,cy:80,path:"M200,60 L248,62 L250,92 L220,98 L198,82 Z"},
  {name:"Chengalpattu",cx:240,cy:110,path:"M210,95 L252,92 L255,128 L228,132 L206,115 Z"},
  {name:"Vellore",cx:178,cy:55,path:"M148,38 L198,36 L200,72 L175,78 L145,62 Z"},
  {name:"Ranipet",cx:155,cy:42,path:"M122,50 L128,28 L155,26 L160,58 L148,65 Z"},
  {name:"Tirupattur",cx:165,cy:72,path:"M140,60 L180,58 L182,85 L162,90 L138,78 Z"},
  {name:"Krishnagiri",cx:152,cy:100,path:"M122,85 L180,82 L182,115 L155,120 L118,108 Z"},
  {name:"Dharmapuri",cx:135,cy:130,path:"M105,115 L165,112 L168,148 L138,152 L102,140 Z"},
  {name:"Salem",cx:148,cy:162,path:"M112,148 L178,145 L180,180 L148,185 L108,172 Z"},
  {name:"Namakkal",cx:162,cy:192,path:"M132,180 L192,178 L195,210 L165,215 L128,202 Z"},
  {name:"Erode",cx:118,cy:185,path:"M88,170 L140,168 L142,202 L115,208 L85,195 Z"},
  {name:"Tiruppur",cx:130,cy:215,path:"M100,202 L160,200 L162,232 L133,237 L97,222 Z"},
  {name:"Coimbatore",cx:100,cy:245,path:"M68,228 L132,226 L135,265 L103,270 L65,255 Z"},
  {name:"The Nilgiris",cx:85,cy:200,path:"M60,185 L112,183 L115,218 L87,223 L57,208 Z"},
  {name:"Tiruvannamalai",cx:205,cy:120,path:"M178,105 L232,103 L235,138 L208,143 L175,128 Z"},
  {name:"Viluppuram",cx:225,cy:148,path:"M195,133 L255,130 L258,165 L228,170 L192,155 Z"},
  {name:"Kallakurichi",cx:200,cy:178,path:"M170,163 L230,161 L232,196 L202,201 L167,186 Z"},
  {name:"Cuddalore",cx:258,cy:158,path:"M238,143 L278,141 L280,175 L260,180 L235,165 Z"},
  {name:"Perambalur",cx:180,cy:208,path:"M152,195 L208,192 L210,225 L182,230 L149,215 Z"},
  {name:"Ariyalur",cx:205,cy:235,path:"M178,220 L232,218 L235,252 L207,257 L175,242 Z"},
  {name:"Thanjavur",cx:220,cy:268,path:"M192,253 L248,250 L250,285 L222,290 L189,275 Z"},
  {name:"Tiruvarur",cx:245,cy:295,path:"M218,280 L272,278 L274,312 L246,317 L215,302 Z"},
  {name:"Nagapattinam",cx:265,cy:320,path:"M238,308 L292,305 L294,338 L266,343 L235,328 Z"},
  {name:"Mayiladuthurai",cx:248,cy:308,path:"M222,295 L275,292 L277,322 L250,327 L219,312 Z"},
  {name:"Tiruchirapalli",cx:178,cy:248,path:"M148,232 L208,230 L210,265 L180,270 L145,255 Z"},
  {name:"Karur",cx:152,cy:232,path:"M122,218 L182,215 L185,248 L155,253 L119,238 Z"},
  {name:"Dindigul",cx:148,cy:272,path:"M118,257 L178,254 L180,290 L150,295 L115,280 Z"},
  {name:"Madurai",cx:175,cy:308,path:"M145,292 L205,290 L207,325 L177,330 L142,315 Z"},
  {name:"Sivaganga",cx:210,cy:328,path:"M182,312 L238,310 L240,345 L212,350 L179,335 Z"},
  {name:"Ramanathapuram",cx:228,cy:358,path:"M198,342 L258,340 L260,375 L230,380 L195,365 Z"},
  {name:"Virudhunagar",cx:188,cy:348,path:"M158,332 L218,330 L220,365 L190,370 L155,355 Z"},
  {name:"Tenkasi",cx:148,cy:368,path:"M118,352 L178,350 L180,385 L150,390 L115,375 Z"},
  {name:"Tirunelveli",cx:168,cy:388,path:"M138,372 L198,370 L200,405 L170,410 L135,395 Z"},
  {name:"Thoothukudi",cx:205,cy:392,path:"M178,377 L232,374 L234,410 L206,415 L175,400 Z"},
  {name:"Kanyakumari",cx:165,cy:420,path:"M140,408 L190,405 L192,435 L165,440 L137,425 Z"},
  {name:"Pudukkottai",cx:215,cy:292,path:"M188,277 L242,275 L244,308 L216,313 L185,298 Z"},
  {name:"Theni",cx:132,cy:315,path:"M102,300 L162,298 L165,332 L135,337 L100,322 Z"}
];

export const TN_DISTRICT_NAMES = TN_DISTRICTS_MAP.map(d => d.name);

export const SEV_COLORS = {
  critical: '#ff3344',
  high: '#ffaa00',
  medium: '#aa55ff',
  low: '#00ff88',
  none: '#263050'
};

export const SEV_LABELS = {
  critical: 'CRITICAL',
  high: 'HIGH',
  medium: 'MEDIUM',
  low: 'LOW',
  none: 'CLEAR'
};
