
// ===================== DATA =====================
const CONFS=["ACC", "Big Ten", "Big 12", "SEC", "Big East", "WCC", "Mountain West", "Atlantic 10", "American", "Missouri Valley", "MAC", "Ivy League", "Horizon", "MAAC", "SWAC", "Sun Belt", "Conference USA", "CAA", "Big West", "WAC", "ASUN", "SoCon", "Summit League", "America East", "Big Sky", "Big South", "MEAC", "NEC", "Ohio Valley", "Patriot League", "Southland"];
const CONF_TIER=[0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3];
const TIER_NAME=["High-major","Upper mid-major","Mid-major","Low-major"];
const CT_SIZE=c=>CONFS[c]==="Ivy League"?4:8;
// Leagues with fewer than 8 teams (or between sizes) use the largest bracket that fits.
const ctFit=(c,n)=>{const m=Math.min(CT_SIZE(c),n);return m>=8?8:m>=4?4:m>=2?2:m};
// name, abbr, primary, secondary, base rating, conference, arena, capacity, crowd (1-5)
const TEAMS0=[
  // ACC
  ["Duke","DUKE","#003087","#FFFFFF",92,0,"Cameron Indoor Stadium",9314,5],["North Carolina","UNC","#7BAFD4","#13294B",86,0,"Dean E. Smith Center",21750,4],
  ["Louisville","LOU","#AD0000","#FFFFFF",84,0,"KFC Yum! Center",22090,4],["Clemson","CLEM","#F56600","#522D80",81,0,"Littlejohn Coliseum",9000,3],
  ["Virginia","UVA","#232D4B","#F84C1E",80,0,"John Paul Jones Arena",14593,3],["Miami","MIA","#005030","#F47321",74,0,"Watsco Center",7972,2],
  ["NC State","NCST","#CC0000","#FFFFFF",79,0,"Lenovo Center",19700,3],["Wake Forest","WAKE","#000000","#9E7E38",75,0,"LJVM Coliseum",14665,2],
  ["Syracuse","SYR","#F76900","#000E54",76,0,"JMA Wireless Dome",35446,4],["Pittsburgh","PITT","#003594","#FFB81C",74,0,"Petersen Events Center",12508,3],
  ["Florida State","FSU","#782F40","#CEB888",74,0,"Donald L. Tucker Center",11500,2],["Georgia Tech","GT","#B3A369","#003057",71,0,"McCamish Pavilion",8600,2],
  ["Virginia Tech","VT","#630031","#CF4420",73,0,"Cassell Coliseum",9275,3],["Boston College","BC","#8A100B","#BC9B6A",69,0,"Conte Forum",8606,2],
  ["Notre Dame","ND","#0C2340","#C99700",74,0,"Purcell Pavilion",9149,2],["SMU","SMU","#0033A0","#C8102E",77,0,"Moody Coliseum",7000,2],
  ["Stanford","STAN","#8C1515","#FFFFFF",74,0,"Maples Pavilion",7233,2],["California","CAL","#003262","#FDB515",71,0,"Haas Pavilion",11858,2],
  // Big Ten
  ["Michigan State","MSU","#18453B","#FFFFFF",87,1,"Breslin Center",14797,5],["Michigan","MICH","#00274C","#FFCB05",88,1,"Crisler Center",12707,4],
  ["Purdue","PUR","#000000","#CFB991",89,1,"Mackey Arena",14876,5],["Indiana","IND","#990000","#FFFFFF",79,1,"Simon Skjodt Assembly Hall",17222,5],
  ["Illinois","ILL","#E84A27","#13294B",86,1,"State Farm Center",15544,4],["Wisconsin","WIS","#C5050C","#FFFFFF",84,1,"Kohl Center",17287,4],
  ["Iowa","IOWA","#FFCD00","#000000",77,1,"Carver-Hawkeye Arena",15400,3],["Ohio State","OSU","#BB0000","#E8ECEE",78,1,"Value City Arena",18809,3],
  ["Maryland","MD","#E03A3E","#FFD520",78,1,"Xfinity Center",17950,4],["Rutgers","RUTG","#CC0033","#FFFFFF",71,1,"Jersey Mike's Arena",8000,3],
  ["Northwestern","NW","#4E2A84","#FFFFFF",72,1,"Welsh-Ryan Arena",7039,2],["Minnesota","MINN","#7A0019","#FFCC33",69,1,"Williams Arena",14625,3],
  ["Nebraska","NEB","#E41C38","#FFFFFF",78,1,"Pinnacle Bank Arena",15147,4],["Penn State","PSU","#041E42","#FFFFFF",70,1,"Bryce Jordan Center",15261,2],
  ["UCLA","UCLA","#2D68C4","#F2A900",84,1,"Pauley Pavilion",13800,4],["USC","USC","#990000","#FFC72C",76,1,"Galen Center",10258,2],
  ["Oregon","ORE","#154733","#FEE123",79,1,"Matthew Knight Arena",12364,4],["Washington","UW","#4B2E83","#B7A57A",71,1,"Alaska Airlines Arena",10000,2],
  // Big 12
  ["Kansas","KU","#0051BA","#E8000D",89,2,"Allen Fieldhouse",16300,5],["Houston","HOU","#C8102E","#FFFFFF",91,2,"Fertitta Center",7035,5],
  ["Iowa State","ISU","#C8102E","#F1BE48",87,2,"Hilton Coliseum",14267,5],["Baylor","BAY","#154734","#FFB81C",80,2,"Foster Pavilion",7500,3],
  ["Texas Tech","TTU","#CC0000","#000000",86,2,"United Supermarkets Arena",15098,4],["BYU","BYU","#002E5D","#FFFFFF",86,2,"Marriott Center",17978,4],
  ["Arizona","ARIZ","#CC0033","#003366",88,2,"McKale Center",14688,5],["Cincinnati","CIN","#E00122","#000000",76,2,"Fifth Third Arena",12012,3],
  ["Kansas State","KSU","#512888","#FFFFFF",74,2,"Bramlage Coliseum",12528,3],["TCU","TCU","#4D1979","#FFFFFF",73,2,"Schollmaier Arena",6800,2],
  ["West Virginia","WVU","#002855","#EAAA00",76,2,"WVU Coliseum",14000,4],["UCF","UCF","#000000","#BA9B37",73,2,"Addition Financial Arena",9432,2],
  ["Utah","UTAH","#CC0000","#FFFFFF",70,2,"Jon M. Huntsman Center",15000,3],["Colorado","COLO","#CFB87C","#000000",72,2,"CU Events Center",11064,3],
  ["Oklahoma State","OKST","#FF7300","#000000",72,2,"Gallagher-Iba Arena",13611,3],["Arizona State","ASU","#8C1D40","#FFC627",71,2,"Desert Financial Arena",14000,2],
  // SEC
  ["Kentucky","UK","#0033A0","#FFFFFF",87,3,"Rupp Arena",20545,5],["Auburn","AUB","#0C2340","#E87722",86,3,"Neville Arena",9121,5],
  ["Alabama","BAMA","#9E1B32","#FFFFFF",87,3,"Coleman Coliseum",15383,4],["Tennessee","TENN","#FF8200","#FFFFFF",87,3,"Thompson-Boling Arena",21678,4],
  ["Florida","FLA","#0021A5","#FA4616",89,3,"O'Connell Center",10133,4],["Arkansas","ARK","#9D2235","#FFFFFF",85,3,"Bud Walton Arena",19368,5],
  ["Texas A&M","TAMU","#500000","#FFFFFF",78,3,"Reed Arena",12989,3],["Ole Miss","MISS","#CE1126","#14213D",76,3,"The Sandy and John Black Pavilion",9500,3],
  ["Mississippi State","MSST","#660000","#FFFFFF",76,3,"Humphrey Coliseum",9100,3],["Missouri","MIZ","#F1B82D","#000000",78,3,"Mizzou Arena",15061,3],
  ["Texas","TEX","#BF5700","#FFFFFF",78,3,"Moody Center",10763,3],["Oklahoma","OU","#841617","#FDF9D8",73,3,"Lloyd Noble Center",10967,2],
  ["LSU","LSU","#461D7C","#FDD023",72,3,"Pete Maravich Assembly Center",13215,3],["Georgia","UGA","#BA0C2F","#000000",76,3,"Stegeman Coliseum",10523,3],
  ["Vanderbilt","VAN","#000000","#CFAE70",79,3,"Memorial Gymnasium",14316,3],["South Carolina","SC","#73000A","#FFFFFF",70,3,"Colonial Life Arena",18000,3],
  // Big East
  ["UConn","UCONN","#000E2F","#FFFFFF",91,4,"Gampel Pavilion",10167,5],["Villanova","NOVA","#00205B","#13B5EA",77,4,"Finneran Pavilion",6500,3],
  ["Marquette","MARQ","#003366","#FFCC00",79,4,"Fiserv Forum",17500,4],["Creighton","CREI","#005CA9","#FFFFFF",79,4,"CHI Health Center",17560,4],
  ["St. John's","SJU","#BA0C2F","#FFFFFF",88,4,"Carnesecca Arena",5602,4],["Xavier","XAV","#0C2340","#9EA2A2",75,4,"Cintas Center",10250,3],
  ["Providence","PROV","#000000","#A5A9AA",73,4,"Amica Mutual Pavilion",12400,4],["Butler","BUT","#13294B","#FFFFFF",74,4,"Hinkle Fieldhouse",9100,4],
  ["Seton Hall","HALL","#004488","#FFFFFF",71,4,"Prudential Center",16514,2],["Georgetown","GTWN","#041E42","#8D817B",71,4,"Capital One Arena",20356,2],
  ["DePaul","DEP","#005EB8","#E4002B",69,4,"Wintrust Arena",10387,1],
  // WCC
  ["Gonzaga","GONZ","#041E42","#C8102E",89,5,"McCarthey Athletic Center",6000,5],["Saint Mary's","SMC","#D80024","#06315B",82,5,"University Credit Union Pavilion",3500,3],
  ["San Francisco","SF","#00543C","#FDBB30",71,5,"War Memorial Gymnasium",5300,2],["Santa Clara","SCU","#862633","#FFFFFF",73,5,"Leavey Center",4700,2],
  ["Washington State","WSU","#981E32","#5E6A71",69,5,"Beasley Coliseum",11671,2],["Oregon State","ORST","#DC4405","#000000",69,5,"Gill Coliseum",9604,2],
  ["LMU","LMU","#8A1538","#00346E",66,5,"Gersten Pavilion",4156,1],["Pepperdine","PEPP","#00205B","#EE7623",61,5,"Firestone Fieldhouse",3104,1],
  ["Portland","PORT","#1E1656","#FFFFFF",60,5,"Chiles Center",4852,1],["San Diego","SD","#002868","#84BCE8",61,5,"Jenny Craig Pavilion",5100,1],
  // Mountain West
  ["San Diego State","SDSU","#A6192E","#000000",79,6,"Viejas Arena",12414,5],["Utah State","USU","#0F2439","#FFFFFF",80,6,"Dee Glen Smith Spectrum",10270,5],
  ["New Mexico","UNM","#BA0C2F","#63666A",78,6,"The Pit",15411,5],["Boise State","BSU","#0033A0","#D64309",75,6,"ExtraMile Arena",12480,3],
  ["Colorado State","CSU","#1E4D2B","#C8C372",73,6,"Moby Arena",8745,3],["UNLV","UNLV","#CF0A2C","#666666",71,6,"Thomas & Mack Center",18776,2],
  ["Nevada","NEV","#003366","#807F84",72,6,"Lawlor Events Center",11536,3],["Wyoming","WYO","#492F24","#FFC425",67,6,"Arena-Auditorium",11612,2],
  ["Fresno State","FRES","#DB0032","#002E6D",63,6,"Save Mart Center",15544,1],["Air Force","AFA","#003087","#8A8D8F",59,6,"Clune Arena",5858,1],
  ["Grand Canyon","GCU","#522398","#FFFFFF",75,6,"Global Credit Union Arena",7000,5],
  // Atlantic 10
  ["Dayton","DAY","#CE1141","#004B8D",77,7,"UD Arena",13435,5],["VCU","VCU","#000000","#FFB300",78,7,"Siegel Center",7637,5],
  ["Saint Louis","SLU","#003DA5","#FFFFFF",75,7,"Chaifetz Arena",10600,3],["Loyola Chicago","LUC","#8A1538","#FDB913",71,7,"Gentile Arena",4486,3],
  ["George Mason","GMU","#006633","#FFCC33",74,7,"EagleBank Arena",10000,2],["Richmond","RICH","#990000","#000066",67,7,"Robins Center",7201,2],
  ["Davidson","DAV","#AC1A2F","#000000",69,7,"Belk Arena",5223,2],["Rhode Island","URI","#75B2DD","#002147",68,7,"Ryan Center",7657,2],
  ["St. Bonaventure","SBU","#54261A","#FFFFFF",69,7,"Reilly Center",5480,3],["Duquesne","DUQ","#041E42","#BA0C2F",66,7,"UPMC Cooper Fieldhouse",3500,1],
  ["Saint Joseph's","SJOE","#9E1B32","#6C6F70",71,7,"Hagan Arena",4200,3],["George Washington","GW","#002855","#E9D3A1",67,7,"Charles E. Smith Center",5000,1],
  // American
  ["Memphis","MEM","#003087","#898D8D",81,8,"FedExForum",18119,4],["Florida Atlantic","FAU","#003366","#CC0000",73,8,"Baldwin Arena",3161,2],
  ["Wichita State","WICH","#000000","#FFCD00",72,8,"Charles Koch Arena",10506,4],["North Texas","UNT","#00853E","#FFFFFF",74,8,"UNT Coliseum",10000,2],
  ["UAB","UAB","#1E6B52","#F4C300",71,8,"Bartow Arena",8508,3],["Temple","TEM","#9D2235","#FFFFFF",65,8,"Liacouras Center",10206,1],
  ["Tulane","TULN","#006747","#418FDE",64,8,"Devlin Fieldhouse",4100,1],["South Florida","USF","#006747","#CFC493",68,8,"Yuengling Center",10411,2],
  ["Charlotte","CLT","#005035","#B9975B",65,8,"Dale F. Halton Arena",9105,1],["Tulsa","TLSA","#002D72","#C8102E",63,8,"Reynolds Center",8355,1],
  // Missouri Valley
  ["Drake","DRKE","#004477","#FFFFFF",75,9,"Knapp Center",6424,3],["Bradley","BRAD","#C8102E","#FFFFFF",72,9,"Carver Arena",10900,3],
  ["Northern Iowa","UNI","#4B116F","#FFCC00",70,9,"McLeod Center",6650,3],["Belmont","BEL","#002469","#C8102E",69,9,"Curb Event Center",5085,2],
  ["Illinois State","ILST","#CE1126","#FFFFFF",69,9,"CEFCU Arena",10200,2],["Indiana State","INST","#00669A","#FFFFFF",65,9,"Hulman Center",9200,3],
  ["Murray State","MUR","#002144","#ECAC00",68,9,"CFSB Center",8602,3],["Southern Illinois","SIU","#720000","#FFFFFF",66,9,"Banterra Center",8339,2],
  ["Evansville","EVAN","#4F2582","#F37321",59,9,"Ford Center",11000,1],["Valparaiso","VALP","#613318","#FFCC00",58,9,"Athletics-Recreation Center",5000,1],
  // MAC
  ["Akron","AKR","#041E42","#A89968",71,10,"James A. Rhodes Arena",5500,2],["Kent State","KENT","#002664","#EAAB00",68,10,"MAC Center",6327,2],
  ["Toledo","TOL","#15397F","#FFD200",66,10,"Savage Arena",7300,2],["Ohio","OHIO","#00694E","#FFFFFF",66,10,"Convocation Center",13080,2],
  ["Miami (OH)","M-OH","#C3142D","#FFFFFF",69,10,"Millett Hall",6400,2],["Ball State","BALL","#BA0C2F","#FFFFFF",61,10,"Worthen Arena",11500,1],
  ["Central Michigan","CMU","#6A0032","#FFC82E",61,10,"McGuirk Arena",5300,1],["Western Michigan","WMU","#6C4023","#F1C500",59,10,"University Arena",5421,1],
  ["Northern Illinois","NIU","#BA0C2F","#000000",57,10,"NIU Convocation Center",10000,1],["Buffalo","BUFF","#005BBB","#FFFFFF",60,10,"Alumni Arena",6100,1],
  // Ivy League
  ["Yale","YALE","#00356B","#FFFFFF",72,11,"John J. Lee Amphitheater",2532,2],["Princeton","PRIN","#E77500","#000000",69,11,"Jadwin Gymnasium",6854,2],
  ["Cornell","CORN","#B31B1B","#FFFFFF",67,11,"Newman Arena",4473,2],["Harvard","HARV","#A51C30","#FFFFFF",64,11,"Lavietes Pavilion",1636,1],
  ["Brown","BRWN","#4E3629","#ED1C24",62,11,"Pizzitola Center",2800,1],["Penn","PENN","#011F5B","#990000",63,11,"The Palestra",8722,3],
  ["Columbia","COLU","#B9D9EB","#1D4F91",60,11,"Levien Gymnasium",2700,1],["Dartmouth","DART","#00693E","#FFFFFF",59,11,"Leede Arena",2100,1],
  // Horizon
  ["Oakland","OAK","#B59A57","#000000",66,12,"OU Credit Union O'rena",4005,2],["Northern Kentucky","NKU","#000000","#FFC72C",63,12,"Truist Arena",9400,2],
  ["Wright State","WRST","#046A38","#CBA052",64,12,"Nutter Center",10400,2],["Milwaukee","MILW","#000000","#FFBD00",63,12,"UWM Panther Arena",10783,1],
  ["Cleveland State","CLEV","#006633","#FFFFFF",62,12,"Wolstein Center",13610,1],["Youngstown State","YSU","#C8102E","#FFFFFF",62,12,"Beeghly Center",5300,1],
  ["Purdue Fort Wayne","PFW","#CFB991","#000000",61,12,"Memorial Coliseum",13000,1],["Robert Morris","RMU","#14234B","#A6192E",65,12,"UPMC Events Center",4000,1],
  // MAAC
  ["Saint Peter's","SPU","#0039A6","#FFFFFF",61,13,"Run Baby Run Arena",3200,2],["Iona","IONA","#6F2C91","#FFC72C",62,13,"Hynes Center",2611,2],
  ["Fairfield","FAIR","#C8102E","#FFFFFF",59,13,"Leo D. Mahoney Arena",3500,1],["Marist","MRST","#C8102E","#FFFFFF",62,13,"McCann Arena",3200,1],
  ["Quinnipiac","QUIN","#002F87","#FFB81C",62,13,"M&T Bank Arena",3570,1],["Siena","SIE","#006F51","#FFC72C",57,13,"MVP Arena",15229,2],
  ["Rider","RID","#981E32","#FFFFFF",56,13,"Alumni Gymnasium",1650,1],["Mount St. Mary's","MSM","#002F6C","#A28D5B",58,13,"Knott Arena",3121,1],
  // SWAC
  ["Grambling State","GRAM","#000000","#F6BE00",57,14,"Fredrick C. Hobdy Assembly Center",7500,2],["Southern","SOU","#3A75C4","#FFD100",59,14,"F.G. Clark Center",7500,3],
  ["Jackson State","JKST","#002147","#FFFFFF",57,14,"Williams Assembly Center",8000,2],["Alcorn State","ALCN","#46166B","#E9A900",55,14,"Davey Whitney Complex",7000,2],
  ["Texas Southern","TXSO","#862633","#A2AAAD",57,14,"H&PE Arena",8100,2],["Prairie View A&M","PVAM","#4F2D7F","#FDB927",53,14,"William J. Nicks Building",6500,1],
  ["Alabama State","ALST","#000000","#C99700",55,14,"Dunn-Oliver Acadome",7400,1],["Alabama A&M","AAMU","#660000","#FFFFFF",54,14,"Elmore Gymnasium",6000,1],
  // Added later: the rest of Division I (new dynasties only).
  ["Fordham", "FOR", "#860038", "#FFFFFF", 59, 7, "Rose Hill Gym", 3200, 2],
  ["La Salle", "LAS", "#00274C", "#FFC72C", 59, 7, "Tom Gola Arena", 3400, 1],
  ["East Carolina", "ECU", "#592A8A", "#FDC82F", 61, 8, "Minges Coliseum", 8000, 2],
  ["Rice", "RICE", "#00205B", "#C1C6C8", 60, 8, "Tudor Fieldhouse", 5208, 1],
  ["UTSA", "UTSA", "#0C2340", "#F15A22", 58, 8, "Convocation Center", 4080, 1],
  ["UIC", "UIC", "#001E62", "#D50032", 63, 9, "Credit Union 1 Arena", 6945, 1],
  ["Bowling Green", "BGSU", "#4F2C1D", "#FE5000", 60, 10, "Stroh Center", 4700, 2],
  ["Eastern Michigan", "EMU", "#006633", "#FFFFFF", 58, 10, "George Gervin GameAbove Center", 8824, 1],
  ["UMass", "UMASS", "#881C1C", "#FFFFFF", 62, 10, "Mullins Center", 9493, 2],
  ["Sacramento State", "SAC", "#043927", "#C4B581", 58, 10, "The Nest", 3000, 1],
  ["Detroit Mercy", "DET", "#002D72", "#E4002B", 55, 12, "Calihan Hall", 7917, 1],
  ["Green Bay", "GB", "#006F3C", "#FFFFFF", 56, 12, "Kress Events Center", 4018, 2],
  ["IU Indy", "IUI", "#990000", "#E8C34D", 52, 12, "Corteva Coliseum", 3000, 1],
  ["Canisius", "CAN", "#0E2240", "#FFBA00", 55, 13, "Koessler Athletic Center", 2196, 1],
  ["Manhattan", "MAN", "#00703C", "#FFFFFF", 55, 13, "Draddy Gymnasium", 2345, 1],
  ["Merrimack", "MRMK", "#002B5C", "#F2A900", 61, 13, "Lawler Arena", 2549, 1],
  ["Niagara", "NIAG", "#582C83", "#FFFFFF", 54, 13, "Gallagher Center", 2400, 1],
  ["Sacred Heart", "SHU", "#CE1141", "#A2AAAD", 58, 13, "William H. Pitt Center", 2062, 1],
  ["Arkansas-Pine Bluff", "UAPB", "#000000", "#F7B500", 50, 14, "H.O. Clemmons Arena", 4500, 1],
  ["Bethune-Cookman", "BCU", "#6F263D", "#F2A900", 56, 14, "Moore Gymnasium", 3000, 1],
  ["Florida A&M", "FAMU", "#F47920", "#00843D", 55, 14, "Al Lawson Center", 9639, 2],
  ["Mississippi Valley State", "MVSU", "#00703C", "#FFFFFF", 47, 14, "Harrison HPER Complex", 6000, 1],
  ["Pacific", "PAC", "#F47920", "#000000", 56, 5, "Alex G. Spanos Center", 6150, 1],
  ["Seattle U", "SEA", "#AA0000", "#FFFFFF", 63, 5, "Redhawk Center", 999, 1],
  ["Hawai'i", "HAW", "#024731", "#FFFFFF", 63, 6, "Stan Sheriff Center", 10300, 3],
  ["UTEP", "UTEP", "#041E42", "#FF8200", 63, 6, "Don Haskins Center", 12222, 3],
  ["App State", "APP", "#000000", "#FFCC00", 62, 15, "Holmes Convocation Center", 8325, 3],
  ["Arkansas State", "ARST", "#CC092F", "#FFFFFF", 67, 15, "First National Bank Arena", 10038, 2],
  ["Coastal Carolina", "CCU", "#006F71", "#A27752", 57, 15, "HTC Center", 3212, 1],
  ["Georgia Southern", "GASO", "#041E42", "#A3AAAE", 59, 15, "Hill Convocation Center", 4000, 2],
  ["Georgia State", "GAST", "#0039A6", "#FFFFFF", 58, 15, "GSU Convocation Center", 8000, 1],
  ["James Madison", "JMU", "#450084", "#CBB677", 65, 15, "Atlantic Union Bank Center", 8500, 3],
  ["Louisiana", "ULL", "#CE181E", "#FFFFFF", 58, 15, "Cajundome", 11550, 2],
  ["Marshall", "MRSH", "#00B140", "#FFFFFF", 62, 15, "Cam Henderson Center", 9048, 2],
  ["Old Dominion", "ODU", "#003057", "#7C878E", 58, 15, "Chartway Arena", 8472, 2],
  ["South Alabama", "USA", "#00205B", "#BF0D3E", 62, 15, "Mitchell Center", 10041, 1],
  ["Southern Miss", "USM", "#000000", "#FFAB00", 56, 15, "Reed Green Coliseum", 8095, 1],
  ["Texas State", "TXST", "#501214", "#8D734A", 60, 15, "Strahan Arena", 10000, 1],
  ["Troy", "TROY", "#8A2432", "#B3B5B8", 64, 15, "Trojan Arena", 5200, 2],
  ["ULM", "ULM", "#840029", "#BA9B37", 53, 15, "Fant-Ewing Coliseum", 7085, 1],
  ["Liberty", "LIB", "#0A254E", "#C41230", 70, 16, "Liberty Arena", 4000, 2],
  ["Middle Tennessee", "MTSU", "#0066CC", "#FFFFFF", 65, 16, "Murphy Center", 11520, 2],
  ["Louisiana Tech", "LT", "#002F8B", "#E31B23", 64, 16, "Thomas Assembly Center", 8000, 2],
  ["Kennesaw State", "KENN", "#000000", "#FDBB30", 63, 16, "KSU Convocation Center", 4600, 1],
  ["Jacksonville State", "JVST", "#CC0000", "#FFFFFF", 63, 16, "Pete Mathews Coliseum", 3500, 1],
  ["Sam Houston", "SHSU", "#F47920", "#002F6C", 62, 16, "Bernard Johnson Coliseum", 6110, 2],
  ["Western Kentucky", "WKU", "#C60C30", "#FFFFFF", 62, 16, "E.A. Diddle Arena", 7326, 3],
  ["New Mexico State", "NMSU", "#861F41", "#FFFFFF", 60, 16, "Pan American Center", 12515, 3],
  ["FIU", "FIU", "#081E3F", "#B6862C", 57, 16, "Ocean Bank Convocation Center", 5000, 1],
  ["Missouri State", "MOST", "#5E0009", "#FFFFFF", 60, 16, "Great Southern Bank Arena", 11000, 2],
  ["Delaware", "DEL", "#00539F", "#FFD200", 56, 16, "Bob Carpenter Center", 5000, 1],
  ["Charleston", "COFC", "#800000", "#F1E6B2", 67, 17, "TD Arena", 5100, 3],
  ["UNC Wilmington", "UNCW", "#006666", "#FFD600", 66, 17, "Trask Coliseum", 5200, 2],
  ["Towson", "TOW", "#000000", "#FFBB00", 63, 17, "SECU Arena", 5200, 2],
  ["Drexel", "DREX", "#07294D", "#FFC600", 63, 17, "Daskalakis Athletic Center", 2509, 1],
  ["Hofstra", "HOF", "#00205B", "#FFC72C", 61, 17, "Mack Sports Complex", 5023, 1],
  ["Northeastern", "NE", "#C8102E", "#000000", 60, 17, "Matthews Arena", 6000, 2],
  ["William & Mary", "W&M", "#115740", "#B9975B", 61, 17, "Kaplan Arena", 8600, 1],
  ["Elon", "ELON", "#73000A", "#B59A57", 61, 17, "Schar Center", 5100, 1],
  ["Campbell", "CAMP", "#F58025", "#000000", 59, 17, "Gore Arena", 3100, 1],
  ["Monmouth", "MON", "#002245", "#FFFFFF", 60, 17, "OceanFirst Bank Center", 4000, 1],
  ["Stony Brook", "STBK", "#990000", "#16243E", 55, 17, "Island Federal Arena", 4160, 1],
  ["Hampton", "HAMP", "#0067AC", "#FFFFFF", 55, 17, "Hampton Convocation Center", 7200, 1],
  ["North Carolina A&T", "NCAT", "#004684", "#FDB927", 55, 17, "Corbett Sports Center", 5700, 2],
  ["UC Irvine", "UCI", "#002855", "#FFD200", 70, 18, "Bren Events Center", 5000, 2],
  ["UC San Diego", "UCSD", "#182B49", "#C69214", 70, 18, "LionTree Arena", 4200, 1],
  ["UC Santa Barbara", "UCSB", "#003660", "#FEBC11", 66, 18, "The Thunderdome", 5600, 2],
  ["UC Riverside", "UCR", "#003DA5", "#FFB81C", 61, 18, "SRC Arena", 3168, 1],
  ["Cal Poly", "CP", "#154734", "#BD8B13", 62, 18, "Mott Athletics Center", 3032, 1],
  ["CSUN", "CSUN", "#D22030", "#000000", 62, 18, "Premier America Credit Union Arena", 1600, 1],
  ["Long Beach State", "LBSU", "#000000", "#F6A800", 60, 18, "Walter Pyramid", 4000, 2],
  ["UC Davis", "UCD", "#022851", "#FFBF00", 59, 18, "University Credit Union Center", 7600, 1],
  ["Cal State Fullerton", "CSUF", "#00274C", "#FF7900", 55, 18, "Titan Gym", 4000, 1],
  ["Cal State Bakersfield", "CSUB", "#003594", "#FFC72C", 56, 18, "Icardo Center", 3497, 1],
  ["Utah Valley", "UVU", "#275D38", "#FFFFFF", 66, 19, "UCCU Center", 8500, 2],
  ["California Baptist", "CBU", "#002B5C", "#A28E5C", 62, 19, "Fowler Events Center", 5050, 2],
  ["Abilene Christian", "ACU", "#4E2683", "#FFFFFF", 61, 19, "Moody Coliseum", 3600, 1],
  ["UT Arlington", "UTA", "#0064B1", "#F58025", 61, 19, "College Park Center", 7000, 1],
  ["Tarleton State", "TARL", "#4F2D7F", "#FFFFFF", 58, 19, "Wisdom Gym", 2000, 2],
  ["Southern Utah", "SUU", "#C8102E", "#FFFFFF", 57, 19, "America First Event Center", 5300, 1],
  ["Utah Tech", "UTU", "#BA1C21", "#002D62", 55, 19, "Burns Arena", 4779, 1],
  ["Lamar", "LAM", "#E31837", "#000000", 62, 30, "Montagne Center", 10080, 1],
  ["Lipscomb", "LIP", "#3E2D7E", "#F4AA00", 67, 20, "Allen Arena", 5028, 2],
  ["Florida Gulf Coast", "FGCU", "#002D72", "#00843D", 63, 20, "Alico Arena", 4633, 2],
  ["North Alabama", "UNA", "#46166B", "#DB9F11", 62, 20, "CB&S Bank Arena", 4000, 1],
  ["Austin Peay", "APSU", "#C41E3A", "#FFFFFF", 60, 20, "F&M Bank Arena", 5500, 1],
  ["Eastern Kentucky", "EKU", "#861F41", "#FFFFFF", 59, 20, "Baptist Health Arena", 6500, 1],
  ["Queens", "QU", "#002855", "#C99700", 59, 20, "Curry Arena", 3200, 1],
  ["Jacksonville", "JAX", "#004236", "#FFFFFF", 58, 20, "Swisher Gym", 1500, 1],
  ["North Florida", "UNF", "#00246B", "#A2AAAD", 58, 20, "UNF Arena", 5800, 1],
  ["Stetson", "STET", "#006747", "#FFFFFF", 55, 20, "Edmunds Center", 5000, 1],
  ["Bellarmine", "BELL", "#BE0F34", "#A7A8AA", 55, 20, "Freedom Hall", 18252, 1],
  ["Central Arkansas", "UCA", "#4F2D7F", "#A7A9AC", 54, 20, "Farris Center", 6000, 1],
  ["West Georgia", "UWG", "#0656A5", "#E31837", 52, 20, "The Coliseum", 6000, 1],
  ["Samford", "SAM", "#002D72", "#C8102E", 66, 21, "Pete Hanna Center", 5000, 2],
  ["Chattanooga", "UTC", "#00386B", "#E0AA0F", 64, 21, "McKenzie Arena", 10995, 2],
  ["Furman", "FUR", "#582C83", "#FFFFFF", 64, 21, "Timmons Arena", 2500, 2],
  ["East Tennessee State", "ETSU", "#041E42", "#FFC72C", 63, 21, "Freedom Hall Civic Center", 6149, 3],
  ["UNC Greensboro", "UNCG", "#0F2044", "#FFB71B", 62, 21, "First Horizon Coliseum", 21000, 1],
  ["Wofford", "WOF", "#000000", "#886E4C", 61, 21, "Jerry Richardson Indoor Stadium", 3400, 1],
  ["Western Carolina", "WCU", "#592C88", "#C1A875", 57, 21, "Ramsey Center", 7826, 1],
  ["Mercer", "MER", "#F76800", "#000000", 56, 21, "Hawkins Arena", 3500, 1],
  ["VMI", "VMI", "#AE122A", "#FFD619", 52, 21, "Cameron Hall", 5029, 1],
  ["The Citadel", "CIT", "#3975B7", "#FFFFFF", 52, 21, "McAlister Field House", 6000, 1],
  ["South Dakota State", "SDST", "#0033A0", "#FFD100", 66, 22, "Frost Arena", 6500, 3],
  ["St. Thomas", "STMN", "#510C76", "#FFFFFF", 65, 22, "Schoenecker Arena", 1800, 1],
  ["North Dakota State", "NDSU", "#0A5640", "#FFC82E", 63, 22, "Scheels Center", 5460, 2],
  ["Omaha", "OMA", "#000000", "#D71920", 63, 22, "Baxter Arena", 7898, 1],
  ["South Dakota", "SDAK", "#AD0000", "#FFFFFF", 59, 22, "Sanford Coyote Sports Center", 6000, 1],
  ["Kansas City", "UMKC", "#0055A4", "#FFD100", 58, 22, "Swinney Recreation Center", 1500, 1],
  ["Oral Roberts", "ORU", "#002F6C", "#C5B783", 58, 22, "Mabee Center", 10154, 2],
  ["North Dakota", "UND", "#009A44", "#000000", 57, 22, "Betty Engelstad Sioux Center", 3300, 1],
  ["Denver", "DEN", "#8B2332", "#C8B783", 55, 22, "Hamilton Gymnasium", 2500, 1],
  ["Vermont", "UVM", "#154734", "#FFD100", 67, 23, "Patrick Gym", 3266, 3],
  ["Bryant", "BRY", "#000000", "#B4975A", 64, 23, "Chace Athletic Center", 2500, 1],
  ["UMass Lowell", "UML", "#0067B1", "#C8102E", 61, 23, "Costello Athletic Center", 2100, 1],
  ["UMBC", "UMBC", "#000000", "#FDB515", 60, 23, "Chesapeake Employers Insurance Arena", 5000, 2],
  ["Maine", "ME", "#003263", "#B0D7FF", 59, 23, "Memorial Gym", 2500, 1],
  ["Albany", "ALB", "#46166B", "#EEB211", 57, 23, "Broadview Center", 4538, 1],
  ["Binghamton", "BING", "#005A43", "#FFFFFF", 55, 23, "Events Center", 5222, 1],
  ["New Hampshire", "UNH", "#041E42", "#FFFFFF", 55, 23, "Lundholm Gym", 3500, 1],
  ["NJIT", "NJIT", "#D22630", "#071D49", 54, 23, "Wellness and Events Center", 1500, 1],
  ["Montana", "MONT", "#70003C", "#999999", 63, 24, "Dahlberg Arena", 7321, 2],
  ["Northern Colorado", "UNCO", "#013C65", "#F6B000", 63, 24, "Bank of Colorado Arena", 2992, 1],
  ["Montana State", "MTST", "#00205B", "#B9975B", 61, 24, "Worthington Arena", 7250, 2],
  ["Portland State", "PRST", "#154734", "#FFFFFF", 60, 24, "Viking Pavilion", 3094, 1],
  ["Weber State", "WEB", "#492365", "#FFFFFF", 60, 24, "Dee Events Center", 11500, 2],
  ["Eastern Washington", "EWU", "#A10022", "#FFFFFF", 59, 24, "Reese Court", 6000, 1],
  ["Idaho State", "IDST", "#F47920", "#000000", 56, 24, "Reed Gym", 3040, 1],
  ["Northern Arizona", "NAU", "#003466", "#FFD200", 58, 24, "Rolle Activity Center", 2000, 1],
  ["Idaho", "IDHO", "#000000", "#B3A369", 57, 24, "Idaho Central Credit Union Arena", 4200, 1],
  ["High Point", "HPU", "#330072", "#FFFFFF", 72, 25, "Qubein Center", 4500, 3],
  ["Winthrop", "WIN", "#872434", "#F0B323", 63, 25, "Winthrop Coliseum", 6100, 2],
  ["UNC Asheville", "UNCA", "#003DA5", "#FFFFFF", 62, 25, "Kimmel Arena", 3200, 1],
  ["Longwood", "LONG", "#003273", "#9EA2A2", 60, 25, "Joan Perry Brock Center", 3000, 2],
  ["Radford", "RAD", "#C2011B", "#FFFFFF", 60, 25, "Dedmon Center", 3302, 1],
  ["Gardner-Webb", "GWEB", "#BB0000", "#000000", 56, 25, "Paul Porter Arena", 3500, 1],
  ["Presbyterian", "PRE", "#003366", "#9E1B32", 56, 25, "Templeton Center", 2000, 1],
  ["Charleston Southern", "CHSO", "#002855", "#A28D5B", 55, 25, "Buccaneer Field House", 881, 1],
  ["USC Upstate", "UPST", "#00703C", "#000000", 53, 25, "G.B. Hodge Center", 878, 1],
  ["Norfolk State", "NSU", "#007A53", "#F2A900", 62, 26, "Echols Hall", 4500, 2],
  ["Howard", "HOW", "#003A63", "#E51937", 58, 26, "Burr Gymnasium", 2700, 2],
  ["North Carolina Central", "NCCU", "#862633", "#A2AAAD", 58, 26, "McDougald-McLendon Arena", 3056, 2],
  ["South Carolina State", "SCST", "#841A2B", "#00205B", 58, 26, "SHM Memorial Center", 3200, 1],
  ["Morgan State", "MORG", "#002F6C", "#F47920", 54, 26, "Hill Field House", 4250, 1],
  ["Delaware State", "DSU", "#E31837", "#0067B1", 53, 26, "Memorial Hall", 3000, 1],
  ["Coppin State", "COPP", "#2E1A47", "#FDB927", 50, 26, "Physical Education Complex", 4100, 1],
  ["Maryland Eastern Shore", "UMES", "#7B1E3A", "#A2AAAD", 50, 26, "Hytche Athletic Center", 5500, 1],
  ["Central Connecticut", "CCSU", "#1B49A2", "#FFFFFF", 60, 27, "Detrick Gymnasium", 2654, 1],
  ["Fairleigh Dickinson", "FDU", "#002B5C", "#C8102E", 56, 27, "Bogota Savings Bank Center", 1852, 1],
  ["LIU", "LIU", "#003A70", "#FFC72C", 55, 27, "Steinberg Wellness Center", 2500, 1],
  ["Saint Francis", "SFU", "#C8102E", "#FFFFFF", 55, 27, "DeGol Arena", 3500, 1],
  ["Le Moyne", "LEM", "#00543C", "#FFC72C", 54, 27, "Ted Grant Court", 2000, 1],
  ["Wagner", "WAG", "#00483A", "#FFFFFF", 54, 27, "Spiro Sports Center", 2100, 1],
  ["Stonehill", "STO", "#2F2A6F", "#FFFFFF", 53, 27, "Merkert Gymnasium", 1560, 1],
  ["Mercyhurst", "MERC", "#004B23", "#002855", 52, 27, "Owen McCormick Court", 1800, 1],
  ["New Haven", "NHVN", "#002855", "#FFC72C", 52, 27, "Jeffrey P. Hazell Athletics Center", 1500, 1],
  ["Chicago State", "CHS", "#006747", "#FFFFFF", 50, 27, "Jones Convocation Center", 7000, 1],
  ["Morehead State", "MORE", "#005EB8", "#FFC72C", 62, 28, "Ellis T. Johnson Arena", 6500, 2],
  ["Little Rock", "UALR", "#6F263D", "#A7A8AA", 61, 28, "Jack Stephens Center", 5600, 1],
  ["SIU Edwardsville", "SIUE", "#C8102E", "#000000", 61, 28, "First Community Arena", 4000, 1],
  ["Southeast Missouri", "SEMO", "#C8102E", "#000000", 60, 28, "Show Me Center", 7000, 2],
  ["UT Martin", "UTM", "#0E3C7A", "#F79428", 58, 28, "Elam Center", 4300, 1],
  ["Tennessee State", "TNST", "#00539F", "#FFFFFF", 56, 28, "Gentry Center", 9100, 1],
  ["Southern Indiana", "USI", "#002D72", "#C8102E", 55, 28, "Screaming Eagles Arena", 4800, 1],
  ["Tennessee Tech", "TNTC", "#4F2984", "#FFDD00", 55, 28, "Eblen Center", 9280, 1],
  ["Western Illinois", "WIU", "#663399", "#FFCC00", 54, 28, "Western Hall", 5139, 1],
  ["Lindenwood", "LIN", "#000000", "#B5A36A", 53, 28, "Robert F. Hyland Arena", 3270, 1],
  ["Eastern Illinois", "EIU", "#004B83", "#A2AAAD", 52, 28, "Lantz Arena", 5300, 1],
  ["Colgate", "COLG", "#821019", "#FFFFFF", 64, 29, "Cotterell Court", 1750, 2],
  ["American", "AMER", "#C4122E", "#002855", 61, 29, "Bender Arena", 4500, 1],
  ["Lehigh", "LEH", "#653600", "#FFFFFF", 59, 29, "Stabler Arena", 5600, 1],
  ["Bucknell", "BUCK", "#E87722", "#003865", 58, 29, "Sojka Pavilion", 4000, 2],
  ["Boston University", "BU", "#CC0000", "#FFFFFF", 58, 29, "Case Gym", 1800, 1],
  ["Navy", "NAVY", "#00205B", "#C5B783", 57, 29, "Alumni Hall", 5710, 2],
  ["Loyola Maryland", "LOYMD", "#00594C", "#A2AAAD", 56, 29, "Reitz Arena", 3000, 1],
  ["Holy Cross", "HC", "#602D89", "#FFFFFF", 55, 29, "Hart Center", 3600, 1],
  ["Lafayette", "LAF", "#98002E", "#FFFFFF", 55, 29, "Kirby Sports Center", 3500, 1],
  ["Army", "ARMY", "#000000", "#D3BC8D", 54, 29, "Christl Arena", 5043, 1],
  ["McNeese", "MCN", "#00529B", "#FFD204", 72, 30, "The Legacy Center", 4200, 3],
  ["Stephen F. Austin", "SFA", "#3D2B6E", "#FFFFFF", 63, 30, "William R. Johnson Coliseum", 7203, 2],
  ["Nicholls", "NICH", "#C8102E", "#A2AAAD", 62, 30, "Stopher Gymnasium", 3800, 1],
  ["SE Louisiana", "SELA", "#006A31", "#F2C300", 60, 30, "University Center", 7500, 1],
  ["Texas A&M-Corpus Christi", "AMCC", "#0067C5", "#007F3E", 60, 30, "American Bank Center", 8000, 1],
  ["UT Rio Grande Valley", "UTRGV", "#F05023", "#000000", 58, 30, "UTRGV Fieldhouse", 2500, 1],
  ["Northwestern State", "NWST", "#492F92", "#F47920", 56, 30, "Prather Coliseum", 3900, 1],
  ["Incarnate Word", "UIW", "#CB333B", "#000000", 54, 30, "McDermott Center", 2000, 1],
  ["East Texas A&M", "ETAM", "#00386C", "#FFC333", 54, 30, "The Field House", 5000, 1],
  ["Houston Christian", "HCU", "#002F87", "#F47920", 53, 30, "Sharp Gymnasium", 1000, 1],
  ["New Orleans", "UNO", "#003399", "#A7A9AC", 52, 30, "Lakefront Arena", 8933, 1]
];
const RIVALS=[["DUKE","UNC","Tobacco Road"],["UK","LOU","Battle for the Bluegrass"],["IND","PUR","Indiana–Purdue"],["KU","KSU","Sunflower Showdown"],
  ["MICH","MSU","Michigan–Michigan State"],["ARIZ","ASU","Duel in the Desert"],["UCLA","USC","Crosstown Rivalry"],["NOVA","SJOE","Holy War"],
  ["GONZ","SMC","Gonzaga–Saint Mary's"],["CIN","XAV","Crosstown Shootout"],["IOWA","ISU","Cy-Hawk Series"],["SYR","GTWN","Syracuse–Georgetown"],
  ["BAMA","AUB","Alabama–Auburn"],["TEX","TAMU","Lone Star Showdown"],["FLA","FSU","Sunshine Showdown"],["UTAH","BYU","Utah–BYU"],
  ["KU","MIZ","Border War"],["ILL","MIZ","Braggin' Rights"],["WIS","MARQ","I-94 Rivalry"],["OKST","OU","Bedlam"],["VCU","RICH","Capital City Classic"],
  ["PENN","PRIN","Penn–Princeton"],["HARV","YALE","Harvard–Yale"],["SDSU","UNM","Battle for the Pit"],["DAY","XAV","Dayton–Xavier"],
  ["SOU","GRAM","Bayou Classic"],["ALST","AAMU","Magic City Classic"],["NCST","UNC","Tobacco Road South"],["TENN","UK","Kentucky–Tennessee"],["CREI","NEB","Creighton–Nebraska"]];
const EVENTS=["Maui Invitational","Battle 4 Atlantis","Players Era Festival","Phil Knight Legacy","Empire Classic","Charleston Classic","Cancún Challenge","Fort Myers Tip-Off","Jimmy V Classic","Champions Classic","Legends Classic","Diamond Head Classic"];
const FF_SITES=["Detroit","San Antonio","Indianapolis","Las Vegas","Phoenix","Atlanta","Houston","New Orleans"];
const REGIONS=["East","South","Midwest","West"];
const SEED_ORDER=[1,16,8,9,5,12,4,13,6,11,3,14,7,10,2,15];
const NCAA_ROUNDS=["First Four","First Round","Second Round","Sweet 16","Elite Eight","Final Four","National Championship"];
const FIRST=["Jaylen","Marcus","Caleb","Tyler","Devin","Isaiah","Jalen","Cole","Bryce","Drew","Trey","Malik","Ethan","Logan","Jordan","Cameron","Xavier","Darius","Kendrick","Mason","Carson","Jackson","Brady","Quinn","Dante","Andre","Elijah","Garrett","Tre","Zion","Nico","Jace","Kobe","Luke","Sam","Hunter","Micah","Tavion","Rashad","DeShawn","Colby","Blake","Grant","Owen","Cooper","Keon","Jayden","Amari","Reggie","Kyle","Chase","Damon","Jamarion","Landon","Silas","Ty","Aaron","Avery","Deion","Kaden","Max","Julian","Tate","Ace","Dylan","RJ","AJ","Tyrese","Cade","Jabari","Paolo","Keegan","Brandon","Donovan","Kam","Zach","Miles","Bennett","Omari","Khalil"];
const LAST=["Williams","Johnson","Carter","Brooks","Mitchell","Harris","Jackson","Thompson","Walker","Robinson","Coleman","Simmons","Bennett","Hayes","Fields","Moss","Bryant","Price","Sanders","Wallace","Griffin","Reed","Hill","Turner","Jenkins","Foster","Barnes","Henderson","Ross","Powell","Wright","Murphy","Cook","Rogers","Morgan","Peterson","Cooper","Bailey","Bell","Gray","James","Watson","Ward","Stewart","Hughes","Washington","Owens","Holmes","Dixon","Gibson","McCoy","Banks","Burke","Shaw","Lane","Pierce","Booker","Kelley","Nelson","Strong","Monroe","Beasley","Whitfield","Dunn","Graves","Ellison","Okafor","Nwosu","Fontenot","Delgado","Kowalski","Okeke","Murray","Lindqvist","Abernathy","Castellano","Petrovic","Ivey","Hargrove","Mbeki","Sears"];

const POS=["PG","SG","SF","PF","C"];
const POS_NAME={PG:"Point guard",SG:"Shooting guard",SF:"Small forward",PF:"Power forward",C:"Center"};
// 13 scholarships: how many at each spot. One starter per spot.
const ROSTER={PG:3,SG:3,SF:2,PF:3,C:2};
const HT={PG:[72,76],SG:[75,78],SF:[77,80],PF:[79,82],C:[82,86]};
const htStr=i=>`${Math.floor(i/12)}'${i%12}"`;
const YRS=["FR","SO","JR","SR","5TH"];
// Final year of eligibility: senior (3) normally, fifth year (4) in a 5-year-eligibility dynasty.
const LASTYR=()=>S&&S.el5?4:3;
const STAR_BASE={2:56,3:63,4:70,5:77};
const NUMS=[0,1,2,3,4,5,10,11,12,13,14,15,20,21,22,23,24,25,30,31,32,33,34,35,40,41,42,44,45,50,55];
const SK=["thr","mid","ins","pas","hnd","reb","pdef","idef","ath"];
const ATTR_NAME={thr:"3-point shooting",mid:"Mid-range",ins:"Finishing",pas:"Passing",hnd:"Ball handling",reb:"Rebounding",pdef:"Perimeter defense",idef:"Interior defense",ath:"Athleticism"};
// Where each position starts on each skill, before archetype and individual quirks.
const POS_BASE={PG:{hnd:5,pas:5,reb:-8,idef:-8,ins:-3},SG:{thr:3,hnd:2,reb:-6,idef:-6},SF:{reb:-2,idef:-2},PF:{reb:4,idef:3,hnd:-4,pas:-3,thr:-3},C:{reb:7,idef:6,ins:3,hnd:-8,pas:-5,thr:-7,mid:-3,pdef:-5}};
// Archetypes: skill offsets vs the player's OVR and how often he looks for his shot.
const ARCH={
  PG:[["Floor General",{pas:8,hnd:5,thr:-2,ins:-3},.85],["Scoring Guard",{thr:5,mid:5,hnd:2,pas:-4},1.3],["Defensive Pest",{pdef:8,ath:3,thr:-4,mid:-3},.7]],
  SG:[["Sharpshooter",{thr:9,ins:-4,pdef:-3},1.15],["Slasher",{ins:6,ath:5,thr:-5},1.1],["3-and-D",{thr:3,pdef:6,hnd:-4,mid:-2},.8]],
  SF:[["Two-Way Wing",{pdef:5,thr:2,mid:1},.95],["Shot Creator",{mid:7,hnd:3,pdef:-4},1.3],["Athletic Wing",{ath:8,ins:4,thr:-5},1]],
  PF:[["Stretch Four",{thr:7,reb:-3,idef:-3},1],["Glass Cleaner",{reb:8,idef:2,thr:-7,mid:-3},.6],["Face-Up Four",{mid:5,ins:3,hnd:2,thr:-3},1.05]],
  C:[["Rim Protector",{idef:9,reb:3,thr:-9,mid:-4},.6],["Post Scorer",{ins:8,mid:2,idef:-3,thr:-8},1.15],["Stretch Big",{thr:7,mid:2,idef:-4,reb:-2},.9]],
};

// Offensive systems: shot diet (rim / mid-range / three), turnover and offensive-rebound tendencies, pace, roster fit.
const OSCH={
  motion:{name:"Motion",desc:"Constant cutting and screening. A balanced shot diet.",fitTxt:"Smart passers at every spot",mix:{rim:.36,mid:.24,three:.40},to:0,orb:0,pace:0,fit:k=>(k.pas+k.thr+k.ins)/3-k.m+1},
  five:{name:"Five-Out",desc:"Space the floor and let it fly from three.",fitTxt:"Shooters, including a stretch big",mix:{rim:.32,mid:.12,three:.56},to:.004,orb:-.03,pace:-1,fit:k=>k.thr-k.m+k.bigThr*.5},
  drive:{name:"Dribble Drive",desc:"Attack the rim off the bounce, kick to shooters.",fitTxt:"Quick guards who finish",mix:{rim:.48,mid:.12,three:.40},to:.008,orb:0,pace:-1,fit:k=>(k.ins+k.ath+k.hnd)/3-k.m},
  post:{name:"Inside-Out",desc:"Feed the post, crash the glass, punish small lineups.",fitTxt:"Skilled bigs who rebound",mix:{rim:.46,mid:.24,three:.30},to:.004,orb:.035,pace:1.5,fit:k=>(k.bigIns+k.reb)/2-k.m},
  princeton:{name:"Princeton",desc:"Patient backdoor cuts and very few turnovers. Shortens the game.",fitTxt:"High-IQ passers",mix:{rim:.40,mid:.18,three:.42},to:-.03,orb:-.03,pace:3,fit:k=>k.pas-k.m},
  pnr:{name:"Ball Screen",desc:"Pick-and-roll with your best creator on almost every trip.",fitTxt:"A star lead guard",mix:{rim:.38,mid:.26,three:.36},to:0,orb:0,pace:0,fit:k=>k.star-k.avgOvr-3},
};
const DSCH={
  man:{name:"Man-to-Man",desc:"Solid, honest defense with no glaring holes.",fitTxt:"Works with any roster",rim:0,mid:0,three:0,sh3:0,to:0,orb:0,pace:0,fit:k=>.5},
  pack:{name:"Pack Line",desc:"Clog the paint and dare them to beat you from deep.",fitTxt:"Disciplined, physical defenders",rim:-.045,mid:.005,three:.01,sh3:.06,to:-.01,orb:-.02,pace:1,fit:k=>(k.idef+k.pdef)/2-k.m},
  zone:{name:"2-3 Zone",desc:"Long arms in a zone. Protects the rim but gives up threes and offensive boards.",fitTxt:"Length and a rim protector",rim:-.04,mid:0,three:.018,sh3:.08,to:.008,orb:.04,pace:1.5,fit:k=>(k.bigIdef+k.reb)/2-k.m},
  press:{name:"Full-Court Press",desc:"Forty minutes of pressure. Turnovers and chaos, and some easy layups allowed.",fitTxt:"Athletes and a deep bench",rim:.03,mid:0,three:0,sh3:-.02,to:.035,orb:0,pace:-3,fit:k=>k.ath-k.m+k.depth*.4},
  switch:{name:"Switch Everything",desc:"Switch every screen with long wings. Kills ball-screen offenses.",fitTxt:"Versatile wings",rim:0,mid:-.02,three:-.012,sh3:0,to:.008,orb:.02,pace:0,fit:k=>k.pdef-k.m},
};
// Extra make-probability edge each offense gets against each defense.
const COUNTER={motion:{zone:.01,switch:.012},five:{zone:.025,pack:.02,switch:-.015},drive:{pack:-.03,man:.01,press:.02},
  post:{zone:-.02,switch:.025,pack:-.015},princeton:{press:.03,man:.012,switch:-.01},pnr:{switch:-.03,zone:.015,press:-.01}};
const TEMPO=[["Grind it out",21.5,"Long, patient possessions. Fewer possessions, so upsets get likelier."],["Deliberate",19.5,"Work for a good look before shooting."],["Balanced",17.5,"Average college pace, about 68 possessions a game."],["Up-tempo",15.5,"Push off misses and get shots early."],["Run and gun",13.5,"Sprint every trip. More possessions favor the more talented team."]];
const BOARDS=[["Get back",-1,"Send everyone back on defense. Fewer offensive boards, no easy run-outs allowed."],["Balanced",0,"Your bigs crash, your guards get back."],["Crash the glass",1,"Send four to the offensive glass. More second chances, more fast breaks allowed."]];
const DIFF=[
  {n:"Rookie",d:"Easiest. Build a dynasty fast.",edge:.006,pts:1.1,ai:0},
  {n:"Varsity",d:"The intended balance. AI programs recruit and develop a little better.",edge:0,pts:1,ai:.35},
  {n:"All-American",d:"Tough. Your team plays slightly below its ratings and gets fewer recruiting points.",edge:-.008,pts:.9,ai:.65},
  {n:"Hall of Fame",d:"Brutal. Cutting down the nets twice is a real achievement.",edge:-.016,pts:.8,ai:.95},
];
const SKILLS={
  off:["Offensive Guru","+0.6% on every shot your team takes, per level"],
  def:["Defensive Mastermind","Opponents shoot 0.6% worse, per level"],
  rec:["Recruiter","+20% recruiting points and +8% commit chance, per level"],
  dev:["Player Developer","+0.4 rating growth for every player each offseason, per level"],
  sec:["Ball Security","8% fewer turnovers, per level"],
  clutch:["Late-Game Manager","+3% free throws and sharper execution in the final four minutes, per level"],
};
const FAC={
  train:["Practice facility & weight room","Every player gains +0.3 rating each offseason, per level"],
  med:["Sports medicine center","25% fewer injuries per level, and players heal faster"],
  rec:["Recruiting lounge","+7% commit chance on recruits and +4 recruiting points every year, per level"],
  film:["Analytics & film room","+0.4% on shots at both ends, per level"],
  acad:["Academic center","Fewer players leave early or hit the transfer portal"],
  travel:["Charter flights","Your team plays better on the road, per level"],
};
const FAC_COST=[10,16,24];
// ===================== HELPERS =====================
let rnd=Math.random; // swapped for a seeded stream during head-to-head games
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function normal(){let u=0,v=0;while(!u)u=rnd();while(!v)v=rnd();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v)}
const qnorm=()=>(rnd()+rnd()+rnd()+rnd()-2)*1.732; // fast, roughly normal
function shuffle(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(rnd()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
function wpickP(list){let t=0;for(const [,w] of list)t+=w;let r=rnd()*t;for(const [p,w] of list){r-=w;if(r<=0)return p}return list[0][0]}
const pick=a=>a[Math.floor(rnd()*a.length)];
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const ordinal=n=>{const s=["th","st","nd","rd"],v=n%100;return n+(s[(v-20)%10]||s[v]||s[0])};
const starStr=n=>"★".repeat(n)+"☆".repeat(5-n);
const pct=(a,b)=>b?(a/b*100).toFixed(1):"–";
const f1=x=>(Math.round(x*10)/10).toFixed(1);

let S=null,PL={};
const T=id=>S.teams[id];
const idOf=abbr=>S.teams.findIndex(t=>t.abbr===abbr);
const fac=k=>(S.fac&&S.fac[k])||0;
const dif=()=>DIFF[S.diff??1];
function news(txt){S.news.unshift(txt);if(S.news.length>40)S.news.pop()}
function wire(tag,text,pid){S.wire=S.wire||[];S.wire.unshift({tag,text,pid,day:dayKey()});if(S.wire.length>40)S.wire.pop();feedWire(tag,text)}
function buildPL(){PL={};for(const t of S.teams)for(const p of t.roster)PL[p.id]=p}
function blank(){return {g:0,min:0,pts:0,fgm:0,fga:0,tpm:0,tpa:0,ftm:0,fta:0,orb:0,drb:0,ast:0,stl:0,blk:0,to:0,pf:0}}
const STATK=["g","min","pts","fgm","fga","tpm","tpa","ftm","fta","orb","drb","ast","stl","blk","to","pf"];

// ===================== PLAYERS & TEAMS =====================
function giveArch(p,ar){
  const L=ARCH[p.pos];p.ar=ar!=null?ar:Math.floor(rnd()*L.length);p.at={};const b=L[p.ar][1];
  for(const k of SK)p.at[k]=Math.round((b[k]||0)+normal()*2);
  const d=p.ht-(HT[p.pos][0]+HT[p.pos][1])/2;p.at.reb+=Math.round(d*1.2);p.at.idef+=Math.round(d);
  return p;
}
const archName=p=>p&&ARCH[p.pos]&&p.at?ARCH[p.pos][p.ar][0]:"";
const usageOf=p=>p.usg||ARCH[p.pos][p.ar][2];
const attrVal=(p,k)=>clamp(p.ovr+((POS_BASE[p.pos]||{})[k]||0)+(p.at?(p.at[k]||0):0),25,99);
// Better players (compared with their own team) go for the low numbers; role players and bigs end up in the 20s-50s.
function freeNumber(t,pl){const used=new Set(t.roster.filter(p=>p!==pl).map(p=>p.no));const f=NUMS.filter(n=>!used.has(n));if(!f.length)return pick(NUMS);if(!pl||pl.ovr==null)return pick(f);
  const oth=t.roster.filter(p=>p!==pl&&p.ovr!=null),avg=oth.length?oth.reduce((s,p)=>s+p.ovr,0)/oth.length:62,q=clamp(.5+(pl.ovr-avg)/14+(pl.st&&!pl.yr?(pl.st-3)*.12:0),0,1),k=(q*2-1)*4.2,big=pl.pos==="C"||pl.pos==="PF"?.35:0;
  const ws=f.map(n=>Math.exp(-(n/55)*k+big*(n>=30?1:0))*(n===0||n===1||n===2||n===3||n===23||n===24?1.25:1));let r=rnd()*ws.reduce((a,b)=>a+b,0);for(let i=0;i<f.length;i++){r-=ws[i];if(r<=0)return f[i]}return f[f.length-1]}
function newPlayer(pos,ovr,yr,st,ar,t){
  const [a,b]=HT[pos],ht=a+Math.floor(rnd()*(b-a+1));
  const p={id:S.nextPid++,no:null,n:genName(),pos,ht,ovr:clamp(Math.round(ovr),40,99),yr,st,inj:0,s:blank(),car:[],aw:[]};p.no=t?freeNumber(t,p):pick(NUMS);
  return giveArch(p,ar);
}
function starsFor(pres){
  const p5=clamp((pres-2.5)*.16,0,.42),p4=clamp(.18+pres*.07,0,.6),p2=clamp((2.5-pres)*.22,0,.45),r=rnd();
  return r<p5?5:r<p5+p4?4:r<p5+p4+p2?2:3;
}
function recruitOvr(st,t){return STAR_BASE[st]+Math.floor(rnd()*6)-(t?[0,2,5,8][CONF_TIER[t.conf]]:0)}
const presOf=base=>clamp(1+(base-68)/5,1,5);
function presFloor(t){const r=TEAMS0.find(x=>x[1]===t.abbr);return r?clamp(presOf(r[4])-1.2,1,3.5):1}
function presStars(t){return Math.round(clamp(t.pres,1,5))}
function makeTeam(r,i){
  const [name,abbr,c1,c2,base,conf,arena,cap,hfa]=r,pres=presOf(base);
  const t={id:i,name,abbr,c1,c2,conf,pres,arena,cap,hfa,roster:[]};
  for(const pos of POS)for(let k=0;k<ROSTER[pos];k++){const yr=Math.floor(rnd()*4);t.roster.push(newPlayer(pos,base+[-6,-2,2,5][yr]+normal()*3-(k?5+k*2.5:0),yr,starsFor(pres),null,t))}
  t.plan=aiPlan(t);
  return t;
}
function addSammy(){
  const t=S.teams.find(x=>x.abbr==="BAMA");if(!t)return;
  const g=t.roster.filter(p=>p.pos==="SG").sort((a,b)=>b.ovr-a.ovr)[0];if(!g)return;
  g.n="Sammy Eyde";g.ovr=98;g.yr=3;g.st=5;g.no=1;g.ht=77;g.star=true;
  giveArch(g,0);for(const k in g.at)g.at[k]+=3; // a sharpshooter who can do everything
}
// Emmett Eyde: an 86 OVR freshman scoring point guard at Wright State in every league. He transfers to St. John's after his freshman year.
function addEmmett(){
  if(S.teams.some(t=>t.roster.some(p=>p.emmett)))return;const t=S.teams.find(x=>x.abbr==="WRST");if(!t)return;
  const g=t.roster.filter(p=>p.pos==="PG").sort((a,b)=>b.ovr-a.ovr)[0];if(!g)return;
  g.n="Emmett Eyde";g.ovr=86;g.yr=0;g.st=5;g.ht=74;g.emmett=true;g.usg=1.6;g.no=t.roster.some(p=>p!==g&&p.no===3)?g.no:3;
  giveArch(g,1);g.at.thr+=5;g.at.mid+=5;g.at.ins+=4;g.at.hnd+=3;g.at.ath+=2;
  if(t.depth&&t.depth.PG)t.depth.PG=[g.id,...t.depth.PG.filter(id=>id!==g.id)];if(typeof buildPL==="function"&&PL)PL[g.id]=g;
}
// Depth chart: your custom order if you set one, otherwise best rating first.
function depthOf(t,pos){
  const ps=t.roster.filter(p=>p.pos===pos),ord=t.depth&&t.depth[pos];
  if(ord&&ord.length){const m=new Map(ord.map((id,i)=>[id,i]));return ps.sort((a,b)=>(m.has(a.id)?m.get(a.id):99)-(m.has(b.id)?m.get(b.id):99)||b.ovr-a.ovr)}
  return ps.sort((a,b)=>b.ovr+(b.mp?mpTrust():0)-a.ovr-(a.mp?mpTrust():0));
}
let DCC=null;
function healthyDepth(t,pos){const k=t.id+pos;if(DCC&&DCC.has(k))return DCC.get(k);const v=depthOf(t,pos).filter(p=>!p.inj&&!p.rsNow&&!p.acad);if(DCC)DCC.set(k,v);return v}
function starters(t){return POS.map(pos=>healthyDepth(t,pos)[0]||depthOf(t,pos)[0]).filter(Boolean)}
function rotation(t){const st=starters(t),bench=t.roster.filter(p=>!p.inj&&!p.rsNow&&!p.acad&&!st.includes(p)).sort((a,b)=>b.ovr-a.ovr);return {st,bench}}
function units(t){
  const o={};for(const pos of POS){const p=healthyDepth(t,pos)[0];o[pos]=p?p.ovr:50}
  const b=rotation(t).bench.slice(0,3);o.BN=b.length?Math.round(b.reduce((s,p)=>s+p.ovr,0)/b.length):50;return o;
}
let OVRC=null;
function ovr(t){if(OVRC){const v=OVRC.get(t);if(v!==undefined)return v}const u=units(t),r=Math.round((u.PG*1.1+u.SG+u.SF+u.PF+u.C*1.05)/5.15*.84+u.BN*.16);if(OVRC)OVRC.set(t,r);return r}
// Team skill profile from the starting five, used for scheme fit.
function skillProfile(t){
  const st=starters(t),k={};for(const s of SK)k[s]=st.reduce((a,p)=>a+attrVal(p,s),0)/Math.max(1,st.length);
  k.m=SK.reduce((a,s)=>a+k[s],0)/SK.length;
  const bigs=st.filter(p=>p.pos==="PF"||p.pos==="C");
  k.bigThr=bigs.length?bigs.reduce((a,p)=>a+attrVal(p,"thr"),0)/bigs.length-k.m:0;
  k.bigIns=bigs.length?bigs.reduce((a,p)=>a+attrVal(p,"ins"),0)/bigs.length:k.m;
  k.bigIdef=bigs.length?bigs.reduce((a,p)=>a+attrVal(p,"idef"),0)/bigs.length:k.m;
  k.avgOvr=st.reduce((a,p)=>a+p.ovr,0)/Math.max(1,st.length);
  k.star=Math.max(...st.filter(p=>p.pos==="PG"||p.pos==="SG").map(p=>p.ovr),0);
  const b=rotation(t).bench.slice(0,3);k.depth=b.length?b.reduce((a,p)=>a+p.ovr,0)/b.length-k.avgOvr+8:0;
  return k;
}
function schemeFits(t){const k=skillProfile(t);return Object.keys(OSCH).map(s=>[s,OSCH[s].fit(k)]).sort((a,b)=>b[1]-a[1])}
function defFits(t){const k=skillProfile(t);return Object.keys(DSCH).map(s=>[s,DSCH[s].fit(k)]).sort((a,b)=>b[1]-a[1])}
function aiPlan(t){
  const o=schemeFits(t).map(([k,v])=>[k,v+normal()*2.5]).sort((a,b)=>b[1]-a[1])[0][0];
  const d=defFits(t).map(([k,v])=>[k,v+normal()*2.5]).sort((a,b)=>b[1]-a[1])[0][0];
  return {o,d,tempo:clamp(2+Math.round(normal()*.8),0,4),boards:clamp(Math.round(normal()*.5),-1,1)};
}
function plan(id){const t=T(id);return t.plan||(t.plan=aiPlan(t))}
function schemeFitEdge(id){const t=T(id),P=plan(id),o=schemeFits(t),d=defFits(t);const ro=o.findIndex(x=>x[0]===P.o),rd=d.findIndex(x=>x[0]===P.d);return (ro===0?.006:ro>=4?-.006:0)+(rd===0?.004:rd>=3?-.004:0)}
function badge(t){return `<span class="badge" style="--b1:${t.c1};--b2:${t.c2}">${esc(t.abbr)}</span>`}
function logo(t,cls=""){return `<span class="logo ${cls}" style="--b1:${t.c1};--b2:${t.c2}">${esc(t.abbr)}</span>`}
function rivalryOf(a,b){const A=T(a).abbr,B=T(b).abbr;const r=RIVALS.find(r=>(r[0]===A&&r[1]===B)||(r[0]===B&&r[1]===A));return r?r[2]:null}

// ===================== SCHEDULE =====================
// 31 game days: 11 non-conference days (Nov–Dec, with Feast Week events), then 20 conference days (Jan–early March).
const NC_DAYS=11,CONF_DAYS=20,DAYS=NC_DAYS+CONF_DAYS,EVENT_DAYS=[4,5,6];
const pairKey=(a,b)=>a<b?a+"-"+b:b+"-"+a;
function perfectMatch(ids,bad){
  for(let t=0;t<300;t++){
    const a=shuffle(ids.slice()),out=[];let ok=true;
    while(a.length){const x=a.pop(),opts=a.filter(y=>!bad(x,y));if(!opts.length){ok=false;break}const y=pick(opts);a.splice(a.indexOf(y),1);out.push([x,y])}
    if(ok)return out;
  }
  return null;
}
function greedyMatch(ids,bad){const a=shuffle(ids.slice()),out=[];while(a.length>1){const x=a.pop(),j=a.findIndex(y=>!bad(x,y));if(j<0)continue;out.push([x,a[j]]);a.splice(j,1)}return out}
// Round-robin by the circle method. Odd conferences get one bye each round.
function circle(ids){
  const a=ids.slice();if(a.length%2)a.push(-1);const n=a.length,rounds=[];
  for(let r=0;r<n-1;r++){const pr=[];for(let i=0;i<n/2;i++){const x=a[i],y=a[n-1-i];if(x>=0&&y>=0)pr.push(r%2?[y,x]:[x,y])}rounds.push(pr);a.splice(1,0,a.pop())}
  return rounds;
}
function makeSchedule(){
  const ids=S.teams.map(t=>t.id),days=[...Array(DAYS)].map(()=>[]),played=new Set(),busy=[...Array(DAYS)].map(()=>new Set());
  const put=(d,h,a,ev)=>{days[d].push([h,a,ev||0]);busy[d].add(h);busy[d].add(a);played.add(pairKey(h,a))};
  const homeOf=(x,y)=>{const px=T(x).pres,py=T(y).pres;return rnd()<(px>py+.5?.78:py>px+.5?.22:.5)?[x,y]:[y,x]};
  // Conference play
  const rivPairs=RIVALS.map(([x,y])=>[idOf(x),idOf(y)]).filter(([a,b])=>a>=0&&b>=0);
  CONFS.forEach((c,ci)=>{
    const m=shuffle(ids.filter(i=>T(i).conf===ci));if(m.length<2)return;
    const r1=shuffle(circle(m)),r2=r1.map(pr=>pr.map(([h,a])=>[a,h]));
    let rounds=r1.slice();
    const need=CONF_DAYS-r1.length;
    if(need>0){
      const isRiv=pr=>pr.some(([h,a])=>rivPairs.some(([x,y])=>pairKey(x,y)===pairKey(h,a)));
      const sec=r2.slice().sort((a,b)=>isRiv(a)-isRiv(b)),chosen=sec.slice(-Math.min(need,sec.length));
      rounds=rounds.concat(shuffle(chosen.filter(r=>!isRiv(r))),chosen.filter(isRiv));
    }
    const slots=[...Array(CONF_DAYS).keys()];
    const use=rounds.length>=CONF_DAYS?slots:shuffle(slots.slice()).slice(0,rounds.length).sort((a,b)=>a-b);
    rounds.slice(0,CONF_DAYS).forEach((pr,k)=>pr.forEach(([h,a])=>put(NC_DAYS+use[k],h,a)));
  });
  // Conference-day byes: match free teams across conferences when we can.
  for(let d=NC_DAYS;d<DAYS;d++){const free=ids.filter(i=>!busy[d].has(i));greedyMatch(free,(a,b)=>T(a).conf===T(b).conf||played.has(pairKey(a,b))).forEach(([x,y])=>{const [h,a]=homeOf(x,y);put(d,h,a)})}
  // Cross-conference rivals meet in December.
  for(const [a,b] of rivPairs)if(T(a).conf!==T(b).conf&&!busy[8].has(a)&&!busy[8].has(b)&&!played.has(pairKey(a,b))){const [h,aa]=rnd()<.5?[a,b]:[b,a];put(8,h,aa)}
  for(let d=0;d<NC_DAYS;d++){
    const free=ids.filter(i=>!busy[d].has(i));
    const pairs=perfectMatch(free,(a,b)=>T(a).conf===T(b).conf||played.has(pairKey(a,b)))||greedyMatch(free,(a,b)=>T(a).conf===T(b).conf||played.has(pairKey(a,b)));
    pairs.forEach(([x,y],k)=>{const ev=EVENT_DAYS.includes(d)?1+((k+d)%EVENTS.length):0;const [h,a]=ev?(rnd()<.5?[x,y]:[y,x]):homeOf(x,y);put(d,h,a,ev)});
  }
  return days;
}
function dayDate(d){
  const y=S.season;let ms;
  if(d<NC_DAYS)ms=Date.UTC(y-1,10,3)+d*4.3*864e5;else ms=Date.UTC(y-1,11,30)+(d-NC_DAYS)*3.45*864e5;
  return new Date(Math.round(ms/864e5)*864e5);
}
// One shared formatter, and each date string is cached (the schedule page formats dozens per render).
const FMTD=typeof Intl!=="undefined"?new Intl.DateTimeFormat("en-US",{weekday:"short",month:"short",day:"numeric",timeZone:"UTC"}):null,FMTC=new Map();
const fmtDate=dt=>{const k=dt.getTime();let v=FMTC.get(k);if(v===undefined){v=FMTD?FMTD.format(dt):dt.toLocaleDateString("en-US",{weekday:"short",month:"short",day:"numeric",timeZone:"UTC"});if(FMTC.size>2000)FMTC.clear();FMTC.set(k,v)}return v};
function phaseDate(){
  if(S.phase==="regular")return fmtDate(dayDate(S.day));
  if(S.phase==="ctourn")return fmtDate(new Date(Date.UTC(S.season,2,11+S.ct.round)));
  if(S.phase==="selection")return fmtDate(new Date(Date.UTC(S.season,2,15)));
  if(S.phase==="ncaa"){const d=[[2,17],[2,19],[2,21],[2,26],[2,28],[3,4],[3,6]][Math.min(6,S.ncaa.round)];return fmtDate(new Date(Date.UTC(S.season,d[0],d[1])))}
  return "Offseason";
}
const dayKey=()=>S?S.phase+(S.phase==="regular"?S.day:S.phase==="ctourn"?S.ct.round:S.phase==="ncaa"?S.ncaa.round:""):"";
const seasonLabel=y=>`${y-1}-${String(y).slice(2)}`;

// ===================== RECORDS & RANKINGS =====================
// Records are read thousands of times per screen; build them once per new result instead of rescanning every game each time.
let RECX={r:null,n:-1,s:null,m:null};
function recIdx(){const R=S.results;if(RECX.r===R&&RECX.n===R.length&&RECX.s===S.season&&RECX.m)return RECX.m;const m=new Map(),get=id=>{let e=m.get(id);if(!e){e={w:0,l:0,cw:0,cl:0,gp:0};m.set(id,e)}return e};
  for(const g of R){const H=get(g.h),A=get(g.a),hw=g.hs>g.as;H.gp++;A.gp++;if(hw){H.w++;A.l++}else{H.l++;A.w++}
    if(g.type==="reg"){const th=T(g.h),ta=T(g.a);if(th&&ta&&th.conf===ta.conf){if(hw){H.cw++;A.cl++}else{H.cl++;A.cw++}}}}
  RECX={r:R,n:R.length,s:S.season,m};return m}
function record(id){const e=recIdx().get(id);return e?{w:e.w,l:e.l}:{w:0,l:0}}
function confRec(id){const e=recIdx().get(id);return e?{w:e.cw,l:e.cl}:{w:0,l:0}}
const recStr=id=>{const r=record(id);return `${r.w}-${r.l}`};
let RK={key:null};
const QUAD=[[14,24,36],[36,48,65],[77,96,115]]; // NET-rank cutoffs for Quad 1-3 at home, neutral, away (scaled to this field)
function quadOf(oppRank,site){const k=site==="h"?0:site==="n"?1:2;return oppRank<=QUAD[0][k]?1:oppRank<=QUAD[1][k]?2:oppRank<=QUAD[2][k]?3:4}
function rankData(){
  const key=S.season+"|"+S.results.length;if(RK.key===key)return RK;
  const ids=S.teams.map(t=>t.id),n={},m={},op={};ids.forEach(i=>{n[i]=0;m[i]=0;op[i]=[]});
  for(const g of S.results){const d=clamp(g.hs-g.as-(g.neutral?0:3),-22,22);m[g.h]+=d;m[g.a]-=d;n[g.h]++;n[g.a]++;op[g.h].push(g.a);op[g.a].push(g.h)}
  let r={};ids.forEach(i=>r[i]=n[i]?m[i]/n[i]:0);
  for(let it=0;it<25;it++){const nr={};let avg=0;ids.forEach(i=>{nr[i]=n[i]?m[i]/n[i]+op[i].reduce((s,o)=>s+r[o],0)/n[i]:0;avg+=nr[i]});avg/=ids.length;ids.forEach(i=>r[i]=nr[i]-avg)}
  const prior={},str={},wp={};
  ids.forEach(i=>{prior[i]=(ovr(T(i))-72)*.9;str[i]=(n[i]*r[i]+6*prior[i])/(n[i]+6);const rc=record(i);wp[i]=n[i]?rc.w/n[i]:.5});
  const sos={};ids.forEach(i=>{let o=op[i];if(!o.length&&S.schedule)o=S.schedule.flatMap(d=>d.filter(p=>p[0]===i||p[1]===i).map(p=>p[0]===i?p[1]:p[0]));sos[i]=o.length?o.reduce((s,x)=>s+str[x],0)/o.length:0});
  const sosRank={};ids.slice().sort((a,b)=>sos[b]-sos[a]).forEach((id,k)=>sosRank[id]=k+1);
  // NET: results only (no preseason opinion), then quadrant wins and bad losses.
  const base={};ids.forEach(i=>base[i]=n[i]?r[i]+(wp[i]-.5)*16:prior[i]);
  const bRank={};ids.slice().sort((a,b)=>base[b]-base[a]).forEach((id,k)=>bRank[id]=k+1);
  const q={};ids.forEach(i=>q[i]={w:[0,0,0,0],l:[0,0,0,0]});
  for(const g of S.results){const hw=g.hs>g.as;
    for(const [me,o,site] of [[g.h,g.a,g.neutral?"n":"h"],[g.a,g.h,g.neutral?"n":"a"]]){const qq=quadOf(bRank[o],site)-1,won=(me===g.h)===hw;won?q[me].w[qq]++:q[me].l[qq]++}}
  const net={};ids.forEach(i=>net[i]=base[i]+(n[i]?q[i].w[0]*.55+q[i].w[1]*.15-q[i].l[2]*.9-q[i].l[3]*1.8+(sos[i]*.25):0));
  const netOrder=ids.slice().sort((a,b)=>net[b]-net[a]),netRank={};netOrder.forEach((id,k)=>netRank[id]=k+1);
  // AP voters: talent early, record and margin later.
  const ap={};ids.forEach(i=>{const k=Math.min(n[i],12)/12;ap[i]=str[i]+(wp[i]-.5)*26*k+q[i].w[0]*.25*k+[1.5,0,-1.5,-4][CONF_TIER[T(i).conf]]});
  RK={key,r,str,sos,sosRank,net,netOrder,netRank,q,ap,order:ids.slice().sort((a,b)=>ap[b]-ap[a])};
  return RK;
}
// AP Poll: 62 voters rank 25 teams. Voters are slow to move teams they ranked last week.
function voteAP(){
  const RD=rankData(),prev=S.ap&&S.ap.season===S.season?S.ap.rank:{},base={};
  RD.order.forEach(i=>{const pr=prev[i];base[i]=RD.ap[i]+(pr&&pr<=25?(26-pr)*.22:0)});
  const cand=RD.order.slice().sort((a,b)=>base[b]-base[a]),pool=cand.slice(0,40),pts={},fpv={};
  const nv=S.ballot&&S.ballot.sent&&!S.ballot.counted&&S.ballot.season===S.season&&S.phase!=="h2h"?61:62;
  for(let v=0;v<nv;v++)pool.map(i=>[i,base[i]+normal()*1.8]).sort((a,b)=>b[1]-a[1]).slice(0,25).forEach(([i],k)=>{pts[i]=(pts[i]||0)+25-k;if(!k)fpv[i]=(fpv[i]||0)+1});
  if(nv===61)ballotCount(pts);
  const voted=Object.keys(pts).map(Number).sort((a,b)=>pts[b]-pts[a]||base[b]-base[a]);
  const order=[...voted,...cand.filter(i=>!pts[i])],rank={};order.forEach((id,k)=>rank[id]=k+1);
  S.apWeek=(S.ap&&S.ap.season===S.season?S.apWeek||1:0)+1;
  S.ap={season:S.season,order,pts,fpv,rank,prev};
  if(nv===61)ballotReact();
}
const rankIds=()=>S.ap&&S.ap.season===S.season?S.ap.order:rankData().order;
function rankOf(id){const A=S.ap&&S.ap.season===S.season?S.ap.rank:null;return A?A[id]:rankIds().indexOf(id)+1}
function rankTag(id){const r=rankOf(id);return r<=25?`<span class="rk">#${r}</span> `:""}
const netOf=id=>rankData().netRank[id];
function confStandings(c){
  const RD=rankData();
  return S.teams.filter(t=>t.conf===c).map(t=>t.id).sort((a,b)=>{
    const A=confRec(a),B=confRec(b),pa=A.w/Math.max(1,A.w+A.l),pb=B.w/Math.max(1,B.w+B.l);
    if(A.w+A.l&&B.w+B.l&&pa!==pb)return pb-pa;if((B.w-B.l)!==(A.w-A.l))return (B.w-B.l)-(A.w-A.l);
    return RD.net[b]-RD.net[a];
  });
}
// Pregame odds: expected margin from ratings and home court.
const HFA_PTS=h=>1.6+h*.55;
function expMargin(h,a,neutral){const m=(ovr(T(h))-ovr(T(a)))*.95+(neutral?0:HFA_PTS(T(h).hfa));return m+seedAdj(h,a,m)}
// First round of the NCAA Tournament: games lean toward the historical point spread for that seed pairing.
// Twelve seeds are better than their ratings say (veteran mid-major champions), and 16 seeds almost never win.
const SEEDLINE={1:25,2:17,3:12.5,4:9,5:6,6:3.5,7:2.5,8:1};
function seedAdj(h,a,m){try{const N=S&&S.phase==="ncaa"&&S.ncaa;if(!N||N.round<1)return 0;const sh=N.seed[h],sa=N.seed[a];if(sh==null||sa==null||sh===sa)return 0;
  if(N.round===1&&sh+sa===17){const line=(sh<sa?1:-1)*SEEDLINE[Math.min(sh,sa)];return (line-m)*.7}
  // Later rounds: a seed is a whole season of evidence, so the better seed gets some of that credit back.
  const line=clamp((sa-sh)*2,-20,20);return (line-m)*.5}catch(e){return 0}}
function seedEdge(id,h,a){const m=(ovr(T(h))-ovr(T(a)))*.95,d=seedAdj(h,a,m);return d?(id===h?1:-1)*d/SEDGE:0}
let SEDGE=280;
function winProb(h,a,neutral){return 1/(1+Math.exp(-expMargin(h,a,neutral)/6.2))}
function lineFor(h,a,neutral){const m=Math.round(expMargin(h,a,neutral)*2)/2;if(Math.abs(m)<.5)return "Pick'em";return `${T(m>0?h:a).abbr} -${Math.abs(m).toFixed(1)}`}

// ===================== GAME ENGINE =====================
// Every trip down the floor is simulated: lineups and fouls, turnovers, shot type, blocks, free throws, rebounds.
function opp(g,id){return id===g.home?g.away:g.home}
function newGame(gm,txt){
  DCC=new Map();
  const {h:home,a:away}=gm,me=id=>id===S.user;
  const g={home,away,neutral:!!gm.neutral,label:gm.label,type:gm.type,txt:!!txt,score:{[home]:0,[away]:0},half:1,clock:1200,over:false,
    fouls:{[home]:0,[away]:0},pf:{},lu:{},stint:{[home]:0,[away]:0},box:{},log:[],shots:[],run:{t:null,p:0},lc:0,lead:{[home]:0,[away]:0},last:null,
    tstat:{[home]:{fgm:0,fga:0,tpm:0,tpa:0,ftm:0,fta:0,reb:0,to:0},[away]:{fgm:0,fga:0,tpm:0,tpa:0,ftm:0,fta:0,reb:0,to:0}},trans:false,flow:[]};
  g.pl={[home]:plan(home),[away]:plan(away)};g.A={};g.agg={};g.mix={};g.el=0;g.luAt={};g.mom=0;g.hc={};g.gd=isGameDay(gm);if(home===S.user||away===S.user)g.pm={};
  for(const id of [home,away])for(const p of T(id).roster){const o={};for(const k of SK)o[k]=attrVal(p,k);g.A[p.id]=o}
  gameBadges(g);
  g.hfa=gm.neutral?0:.0045+T(home).hfa*.0019;
  const mo=id=>clamp((S.mo&&S.mo[id])||0,-3,3)*.0025;
  const edge=id=>mo(id)+schemeFitEdge(id)+(me(id)?(isSeniorNight(gm)?.005:0)+dif().edge+(anaOn()?.003:0)+fac("film")*.004+(id===away&&!gm.neutral?fac("travel")*.003:0)+S.coach.off*.006:0)+((id===home||id===away)&&!me(id)&&(home===S.user||away===S.user)&&defendingChamp()?.004:0)+(gm.type==="ncaa"?seedEdge(id,home,away):0);
  const dedge=id=>me(id)?S.coach.def*.006+fac("film")*.004:0;
  g.pb=home===S.user||away===S.user?pracBoost(S.user):null;
  g.edge={[home]:edge(home),[away]:edge(away)};g.dedge={[home]:dedge(home),[away]:dedge(away)};
  if(!gm.neutral&&rivalryOf(home,away))g.hfa+=.003;
  if(g.gd&&!gm.neutral)g.hfa+=.003;
  if(!gm.neutral)g.hfa+=mmCrowd(gm);
  if(!gm.neutral){g.hfa+=ssEdge(gm);if(gm.h===S.user&&S.phase!=="h2h"&&S.ss&&S.ss.team===S.user){g.ssT=S.ss.trad.slice();g.heckId=(T(away).roster.slice().sort((a,b)=>b.ovr-a.ovr)[0]||{}).id}}
  if(S.phase!=="h2h"&&S.ss&&S.ss.team===S.user&&S.ss.trad.includes("road")&&(gm.a===S.user||(gm.neutral&&gm.h===S.user)))g.edge[S.user]+=gm.neutral?.003:.002;
  for(const id of [home,away])g.edge[id]+=trashEdge(gm,id);
  g.haunt=!gm.neutral&&!!haunted(T(home));const mine=home===S.user||away===S.user;g.heat=heatOf(gm)+(mine&&isDem("fiery")?.3:0);if(mine&&isDem("tac"))g.edge[S.user]+=.004;
  if(mine){const myS=S.user,oo=home===myS?away:home,dOv=ovr(T(oo))-ovr(T(myS));if(isDem("lion")){g.dedge[myS]+=.004;g.edge[myS]-=.002}if(isDem("mind"))g.heat+=.2;if(isDem("dog"))g.edge[myS]+=dOv>=3?.006:dOv<=-5?-.003:0;if(home===myS&&!gm.neutral&&hypeOf(gm)>=80)g.hfa+=.002;if(home===myS&&!gm.neutral&&tvFor(gm))g.hfa+=.001}
  revengeSet(g);g.ref=refFor(gm);
  if(mine&&isDem("kiff")){g.kmode=Math.random()<.5?"hot":"calm";if(g.kmode==="hot")g.heat+=.4;const ko=home===S.user?away:home;if(isRivalCoach(ko)&&beefOf(T(ko))>=25)g.edge[S.user]+=.004}
  for(const id of [home,away])setLineup(g,id,true);
  // Opening tip: the bigger center usually wins it.
  const ch=g.lu[home][4],ca=g.lu[away][4],pH=clamp(.5+((ch?attrVal(ch,"ath")+ch.ht:0)-(ca?attrVal(ca,"ath")+ca.ht:0))*.02,.25,.75);
  g.tip=rnd()<pH?home:away;g.poss=g.tip;
  say(g,`${gm.label}: ${T(away).name} ${g.neutral?"vs":"at"} ${T(home).name}. ${T(g.tip).abbr} win the opening tip.`,true);
  if(txt&&isSeniorNight(gm)){const sn=seniorsOf(T(home));if(sn.length)say(g,`Senior Night at ${T(home).arena}: ${sn.map(p=>p.n).join(", ")} honored before tip-off.`,true)}
  return g;
}
const mmss=s=>{s=Math.max(0,Math.ceil(s));return `${Math.floor(s/60)}:${String(s%60).padStart(2,"0")}`};
function periodName(h){return h===1?"1st half":h===2?"2nd half":h===3?"OT":`${h-2}OT`}
function say(g,txt,big){if(!g.txt)return;g.log.unshift({txt,hl:!!big,t:`${g.half<=2?["","1H","2H"][g.half]:periodName(g.half)} ${mmss(g.clock)}`});if(g.log.length>160)g.log.pop();g.last={txt,big:!!big}}
function bx(g,p){return g.box[p.id]||(g.box[p.id]={min:0,pts:0,fgm:0,fga:0,tpm:0,tpa:0,ftm:0,fta:0,orb:0,drb:0,ast:0,stl:0,blk:0,to:0,pf:0})}
function add(g,p,k,v=1){if(p)bx(g,p)[k]+=v}
// Real teams ease off with a big lead (walk-ons, fewer full-court pushes) and the trailing team keeps chucking.
// That keeps mismatches looking like real box scores: 30-point routs happen, 60-point ones almost never do.
function blowAdj(g,o,d){const L=g.score[o]-g.score[d],k=g.half>=2?1:.6;if(L>10)return Math.min(.17,(L-10)*.0085)*k;if(L<-10)return -Math.min(.06,(-L-10)*.003)*k;return 0}
function garbageTime(g){const d=Math.abs(g.score[g.home]-g.score[g.away]);return g.half>=2&&((g.clock<240&&d>=18)||(g.clock<480&&d>=26))}
function clutchTime(g){return g.half>=2&&g.clock<=240&&Math.abs(g.score[g.home]-g.score[g.away])<=8}
// Pick the five on the floor. Starters play most of the game; foul trouble, injuries and blowouts change that.
function setLineup(g,id,fresh){
  const t=T(id),gb=garbageTime(g),cl=clutchTime(g)||g.half>2,used=new Set(),out=[];
  const avail=p=>!p.inj&&!p.rsNow&&!p.acad&&(g.pf[p.id]||0)<5&&!used.has(p.id);
  const trouble=p=>{const f=g.pf[p.id]||0;return !cl&&((g.half===1&&f>=2)||(f>=4&&g.clock>300))};
  for(const pos of POS){
    let L=healthyDepth(t,pos).filter(avail);
    if(!L.length)L=t.roster.filter(avail).sort((a,b)=>b.ovr-a.ovr);
    if(!L.length)continue;
    const ok=L.filter(p=>!trouble(p)||rnd()<.25),c=ok.length?ok:L;let p;
    if(fresh)p=c[0];
    else if(gb)p=c.length>1&&rnd()<.85?c[1+Math.floor(rnd()*(c.length-1))]:c[0];
    else{const a=c[0],b=c[1];if(!b)p=a;else{const ps=clamp(.74+(a.ovr-b.ovr)*.012+(cl?.16:0),.55,.96);p=rnd()<ps?a:(c[2]&&rnd()<.12?c[2]:b)}}
    used.add(p.id);out.push(p);
  }
  if(typeof lineupHook==="function"){const o2=lineupHook(g,id,out,fresh);if(o2&&o2.length===5)out.splice(0,out.length,...o2)}
  // Safety net: anyone on the floor gets ratings even if they joined after tip-off.
  for(const p of out)if(!g.A[p.id]){const o={};for(const k of SK)o[k]=attrVal(p,k);g.A[p.id]=o}
  creditMin(g,id);g.lu[id]=out;g.stint[id]=150+rnd()*220;
  // Cache what the possession engine needs to know about these five.
  const A=g.A,n=Math.max(1,out.length),av=k=>out.reduce((s,p)=>s+A[p.id][k],0)/n,m=out.reduce((s,p)=>s+p.ovr,0)/n;
  const big=out.slice().sort((a,b)=>A[b.id].idef-A[a.id].idef)[0],bw=(p,k,f)=>hasGB(g,p,k)?f:1;
  g.agg[id]={gen:out.some(p=>hasGB(g,p,"general")),hnd:av("hnd"),pdef:av("pdef"),idef:big?A[big.id].idef*.4+av("idef")*.6:60,reb:av("reb"),big,
    use:out.map(p=>[p,usageOf(p)*Math.exp(clamp(p.ovr-m,-15,11)/22)]),
    to:out.map(p=>[p,usageOf(p)*Math.max(1,p.ovr-50)*(A[p.id].hnd<68?1.4:1)]),
    stl:out.map(p=>[p,Math.max(1,A[p.id].pdef-48)*bw(p,"hawk",1.6)]),orb:out.map(p=>[p,Math.pow(Math.max(1,A[p.id].reb-35),.8)*bw(p,"glass",1.4)]),
    drb:out.map(p=>[p,Math.pow(Math.max(1,A[p.id].reb-30),.8)*bw(p,"glass",1.4)]),pas:out.map(p=>[p,Math.max(1,A[p.id].pas-45)*bw(p,"general",1.3)])};
}
// Minutes are credited when a lineup leaves the floor (and at each period break).
function tick(g,sec){sec=Math.min(sec,g.clock);if(sec<=0)return;g.clock-=sec;g.el+=sec;g.stint[g.home]-=sec;g.stint[g.away]-=sec}
function creditMin(g,id){const L=g.lu[id];if(!L)return;const dt=g.el-(g.luAt[id]||0);if(dt>0)for(const p of L)bx(g,p).min+=dt;g.luAt[id]=g.el}
function ftPct(g,p,id){const A=g.A[p.id];return clamp(.6+((A.thr+A.mid)/2-55)*.0075-(p.pos==="C"?.05:0)+(id===S.user?S.coach.clutch*.03+(g.pb?g.pb.ft:0):0)+(hasGB(g,p,"ft")?.06:0)-(g.ssT&&id===g.away&&g.ssT.includes("distract")?.02:0)-(id!==S.user&&(g.home===S.user||g.away===S.user)&&isDem("mind")?.02:0),.45,.95)}
function score(g,id,pts,p){
  const o=opp(g,id),before=g.score[id]-g.score[o];g.score[id]+=pts;if(g.pm){for(const q of g.lu[id]||[])g.pm[q.id]=(g.pm[q.id]||0)+pts;for(const q of g.lu[o]||[])g.pm[q.id]=(g.pm[q.id]||0)-pts}add(g,p,"pts",pts);const after=g.score[id]-g.score[o];
  if(before<=0&&after>0)g.lc++;
  g.lead[id]=Math.max(g.lead[id],after);momShift(g,id,pts);
  if(g.run.t===id)g.run.p+=pts;else g.run={t:id,p:pts};
  if(g.txt&&g.run.p>=10&&g.run.p-pts<10)g.runMsg=`${T(id).abbr} on a ${g.run.p}-0 run.`;
  if(g.txt)g.flow.push([Math.round(g.half<=2?(g.half-1)*1200+1200-g.clock:2400+(g.half-3)*300+300-g.clock),g.score[g.home]-g.score[g.away]]);
}
function shotSpot(g,o,type){
  const right=(o===g.home)===(g.half%2===1),bx0=right?887.5:52.5,dir=right?-1:1;
  let d,th=(rnd()*2-1)*(type==="three"?1.35:1.25);
  if(type==="rim")d=2+rnd()*30;else if(type==="mid")d=70+rnd()*130;else{d=225+rnd()*38;if(Math.abs(th)>1.2)d=218+rnd()*20}
  const x=clamp(bx0+dir*Math.cos(th)*d,6,934),y=clamp(250+Math.sin(th)*d,6,494);return [Math.round(x),Math.round(y)];
}
function freeThrows(g,o,d,p,n,oneAndOne){
  let made=0,last=false;const pr=ftPct(g,p,o)-(clutchTime(g)&&g.clock<60?.03:0);
  for(let i=0;i<n;i++){
    const ok=rnd()<pr;add(g,p,"fta");g.tstat[o].fta++;if(ok){made++;add(g,p,"ftm");g.tstat[o].ftm++;score(g,o,1,p)}
    last=!ok&&i===n-1;if(oneAndOne&&i===0&&!ok){last=true;break}
  }
  return {made,missLast:last};
}
function foulOn(g,d,f){add(g,f,"pf");g.pf[f.id]=(g.pf[f.id]||0)+1;g.fouls[d]++;if(g.pf[f.id]>=5){say(g,`${f.n} (${T(d).abbr}) has FOULED OUT.`,true);g.stint[d]=0}}
function shootingFoul(g,d,shooter){
  const ld=g.lu[d],slot=g.lu[opp(g,d)].indexOf(shooter),f=ld[slot>=0&&slot<ld.length?slot:Math.floor(rnd()*ld.length)]||ld[0];
  foulOn(g,d,f);return f;
}
function rebound(g,o,d,mod){
  const P=g.pl[o],Q=g.pl[d],aO=g.agg[o],aD=g.agg[d];
  const orbP=clamp(.29+OSCH[P.o].orb+DSCH[Q.d].orb+P.boards*.035+(aO.reb-aD.reb)*.003+(mod||0)+(g.pb&&o===S.user?g.pb.orb:0)+(o===S.user&&isDem("old")?.025:0),.12,.48);
  if(rnd()<orbP){const r=wpickP(aO.orb);add(g,r,"orb");g.tstat[o].reb++;return {off:true,p:r}}
  const r=wpickP(aD.drb);add(g,r,"drb");g.tstat[d].reb++;
  g.trans=rnd()<.14+P.boards*.05;return {off:false,p:r};
}
function mixFor(g,p,o,d){
  const k=p.id;if(g.mix[k])return g.mix[k];
  const OS=OSCH[g.pl[o].o],DS=DSCH[g.pl[d].d];
  let rim=OS.mix.rim-DS.sh3*.7,mid=OS.mix.mid-DS.sh3*.3,three=(OS.mix.three+DS.sh3)*1.3;
  three*=clamp(1+atOf(p,"thr")*.06,.15,2.2)*(p.pos==="C"&&archName(p)!=="Stretch Big"?.2:1);
  rim*=clamp(1+(atOf(p,"ins")+atOf(p,"ath")*.5)*.05,.4,2);mid*=clamp(1+atOf(p,"mid")*.06,.3,2);
  return g.mix[k]=[["rim",Math.max(.02,rim)],["mid",Math.max(.02,mid)],["three",Math.max(.02,three)]];
}
const SHOT_TXT={
  rim:[p=>`${p.n} finishes at the rim`,p=>`${p.n} lays it in off the glass`,p=>`${p.n} scores on a floater in the lane`,p=>`${p.n} spins baseline and scores`],
  dunk:[p=>`${p.n} THROWS IT DOWN`,p=>`${p.n} with a two-handed slam`,p=>`${p.n} rises up and DUNKS`],
  mid:[p=>`${p.n} hits a pull-up jumper`,p=>`${p.n} knocks down a fadeaway from the elbow`,p=>`${p.n} drills a mid-range J`,p=>`${p.n} hits a turnaround in the post`],
  three:[p=>`${p.n} drains a three from the wing`,p=>`${p.n} buries a corner three`,p=>`${p.n} hits a deep three`,p=>`${p.n} cashes a step-back three`],
};
function possession(g){
  const o=g.poss,d=opp(g,o),P=g.pl[o],Q=g.pl[d],OS=OSCH[P.o],DS=DSCH[Q.d];g.mom*=.97;
  for(const id of [o,d])if(g.stint[id]<=0||g.lu[id].length<5||g.lu[id].some(p=>(g.pf[p.id]||0)>=5))setLineup(g,id);
  if(g.heat)heatCheck(g);
  if(g.haunt&&g.txt&&!g.ghostMsg&&clutchTime(g)){g.ghostMsg=1;const H=haunted(T(g.home));say(g,`The lights flicker at ${T(g.home).arena}. Old-timers say ${H[0]} is watching.`,true)}
  const lead=g.score[o]-g.score[d],fin=g.half>=2,late=fin&&g.clock<=60;
  // A trailing defense fouls on purpose to stop the clock.
  if(late&&lead>0&&lead<=(g.clock<=40?9:6)){
    const lo=g.lu[o];tick(g,1+rnd()*4);
    const target=rnd()<.6?lo.slice().sort((a,b)=>ftPct(g,a,o)-ftPct(g,b,o))[0]:pick(lo),f=pick(g.lu[d]);
    foulOn(g,d,f);
    if(g.fouls[d]<7){say(g,`${T(d).abbr} foul to stop the clock (team foul ${g.fouls[d]}). ${T(o).abbr} inbound.`);return}
    const oo=g.fouls[d]<10,r=freeThrows(g,o,d,target,2,oo);
    say(g,`Intentional foul on ${target.n}${oo?", one-and-one":""}. He makes ${r.made}. ${T(o).abbr} lead by ${g.score[o]-g.score[d]}.`,true);
    if(r.missLast){const rb=rebound(g,o,d,-.16);if(rb.off){say(g,`${rb.p.n} grabs the offensive board!`);return}}
    g.poss=d;return;
  }
  // Leading with the shot clock longer than the game clock: dribble it out.
  if(fin&&lead>0&&g.clock<=30){tick(g,g.clock);say(g,`${T(o).abbr} dribble out the clock.`);return}
  let len=clamp(TEMPO[P.tempo][1]+OS.pace+DS.pace+qnorm()*4.5,4,30),mode="n";if(ruleOn("sc24"))len=Math.min(24,len*.84);if(g.adj)len=clamp(len*adjPace(g,o),4,30);
  if(g.trans){len=3+rnd()*5;mode="trans";g.trans=false}
  if(fin&&g.clock<=35&&lead<=0&&lead>=-2){len=Math.max(1,g.clock-1-rnd()*4);mode="last"}
  else if(fin&&g.clock<=30&&lead===-3){len=Math.max(1,Math.min(len,g.clock-2));mode="three"}
  else if(late&&lead<0){len=Math.min(len,5+rnd()*5);if(lead<=-4)mode="three"}
  else if(fin&&lead>0&&g.clock<=150)len=clamp(24+rnd()*6,4,30);
  const buzzer=len>=g.clock;tick(g,len);
  attempt(g,o,d,mode,buzzer);
}
function attempt(g,o,d,mode,buzzer){
  const P=g.pl[o],Q=g.pl[d],OS=OSCH[P.o],DS=DSCH[Q.d],me=o===S.user,A=g.A;
  const cr=g.hfa?g.hfa*clamp(1+(g.mom||0)*.6,.4,1.6):0,hfa=o===g.home?cr:-cr,cl=clutchTime(g),edge=g.edge[o]-g.dedge[d]+hfa+(g.mom||0)*(o===g.home?.008:-.008)+(cl&&me?S.coach.clutch*.01:0)+(COUNTER[P.o][Q.d]||0)+(g.haunt&&cl&&o===g.away?-.02:0)+(cl&&me&&(isDem("ice")||(isDem("kiff")&&g.kmode==="calm"))?.006:0)+(me&&g.half>=2&&isDem("motiv")?(g.score[o]<g.score[d]?.009:g.score[o]-g.score[d]>=8?-.004:0):0)+(g.fire&&g.el<g.fire.until&&g.fire.id===o?g.fire.v:0)+(g.xb&&g.xb[o]&&g.el<g.xb[o].until?g.xb[o].v:0);
  let putback=null;
  for(let k=0;k<5;k++){
    if(k>0){if(g.clock<=0)break;tick(g,2+rnd()*5)}
    const lo=g.lu[o],ld=g.lu[d],aO=g.agg[o],aD=g.agg[d];
    if(k===0&&mode!=="last"){
      // Turnover
      const toP=clamp((.165+OS.to+DS.to+(P.tempo-2)*.004-(aO.hnd-aD.pdef)*.0013-edge*.6)*(me?1-.08*S.coach.sec:1)*(mode==="trans"?.8:1)*(g.pb&&me?1-g.pb.to:1)*(aO.gen?.95:1)*(me&&isDem("strict")?.95:1)*(d===S.user&&isDem("gamble")?1.08:1),.07,.3);
      if(rnd()<toP){
        const loser=wpickP(aO.to);add(g,loser,"to");g.tstat[o].to++;
        if(rnd()<.5+(Q.d==="press"?.12:0)){const st=wpickP(aD.stl);add(g,st,"stl");g.trans=rnd()<.7;
          if(g.txt)say(g,pick([`${st.n} picks ${loser.n}'s pocket. Steal, ${T(d).abbr}.`,`${st.n} jumps the passing lane and steals it.`,`${st.n} strips ${loser.n}. ${T(d).abbr} ball.`]),g.trans&&rnd()<.3)}
        else if(g.txt)say(g,pick(Q.d==="press"?[`${loser.n} gets trapped and throws it away against the press.`,`Ten-second violation on ${T(o).abbr} against the press.`]:[`${loser.n} travels.`,`${loser.n} throws it out of bounds.`,`Shot-clock violation on ${T(o).abbr}.`,`Offensive foul on ${loser.n}.`]));
        g.poss=d;return;
      }
      // Reach-ins and off-ball fouls. In the bonus they go to the line.
      if(rnd()<.09*(S.sliders&&S.phase!=="h2h"?slider("foul"):1)){
        const f=pick(ld),fp=pick(lo);foulOn(g,d,f);
        if(g.fouls[d]>=7){const oo=g.fouls[d]<10,r=freeThrows(g,o,d,fp,2,oo);
          say(g,`Foul on ${f.n}. ${fp.n} goes to the line ${oo?"for a one-and-one":"in the double bonus"} and makes ${r.made}.`);
          if(r.missLast){const rb=rebound(g,o,d,-.15);if(rb.off){putback=rb.p;continue}}
          g.poss=d;return}
      }
    }
    // The shot
    const PC=k===0&&!putback&&mode==="n"&&me&&S.pbook&&S.pbook.length?pbCall(g,o,lo):null;
    const sh=PC?PC.p:putback&&rnd()<.55?putback:wpickP(aO.use),Sa=A[sh.id];
    const sl=lo.indexOf(sh),df=ld[sl>=0&&sl<ld.length?sl:0]||ld[0];
    let type=PC?PC.type:putback&&sh===putback?"rim":mode==="three"?"three":mode==="trans"&&rnd()<.6?"rim":wpickP(mixFor(g,sh,o,d));
    if(g.adj&&!PC&&!(putback&&sh===putback))type=adjType(g,o,type,rnd);
    if(!PC&&!(putback&&sh===putback)&&S.sliders&&S.phase!=="h2h")type=slMix(type,rnd);
    const dP=A[df.id].pdef*.55+aD.pdef*.45;
    let mk;
    if(type==="rim")mk=.505+((Sa.ins*.7+Sa.ath*.3)-72)*.0017-(aD.idef-72)*.0013+DS.rim+(putback?.06:0)+(mode==="trans"?.1:0);
    else if(type==="mid")mk=.36+(Sa.mid-72)*.0017-(dP-72)*.0011+DS.mid;
    else mk=.32+(Sa.thr-72)*.0019-(dP-72)*.0009+DS.three-(mode==="three"&&g.clock<8?.05:0);
    const pb=g.pb;if(pb&&me)mk+=(type==="three"?pb.three:type==="rim"?pb.rim:0)+pb.all+(g.half>=2&&g.clock<600?pb.late:0);if(pb&&d===S.user)mk-=pb.def+pb.all*.5;if(type==="three"&&d===S.user&&isDem("gamble"))mk+=.012;if(g.ssT)mk+=ssLive(g,o,sh,type);if(g.rev&&g.rev.has(sh.id))mk+=.025;
    if(PC)mk+=PC.b;mk+=abilMk(g,o,d,type,cl);if(g.adj)mk+=adjMk(g,o,d,sh);if(type==="three"&&ruleOn("three"))mk-=.015;if(type==="rim"&&ruleOn("lane"))mk-=.012;
    mk+=hcMod(g,sh)+(type==="three"&&hasGB(g,sh,"range")?.015:0)+(type==="rim"&&hasGB(g,sh,"finisher")?.02:0)+(cl&&hasGB(g,sh,"clutch")?.03:0)-(hasGB(g,df,"lock")?.02:0);mk-=blowAdj(g,o,d);mk=clamp(mk+edge,.08,.88);
    const fouled=rnd()<(type==="rim"?.2:type==="mid"?.07:.016)*refFoul(g,d);
    // Blocks
    if(type==="rim"&&!fouled){const big=aD.big;
      if(big&&rnd()<clamp(.05+(A[big.id].idef-72)*.0025+(archName(big)==="Rim Protector"?.03:0)+(hasGB(g,big,"blocker")?.03:0),.01,.19)){
        add(g,sh,"fga");g.tstat[o].fga++;add(g,big,"blk");if(g.txt)g.lsh=sh.id;if(g.txt)g.shots.push([...shotSpot(g,o,type),0,o,sh.id]);zoneAdd(g,sh,type,false);
        say(g,`${big.n} BLOCKS ${sh.n} at the rim!`,rnd()<.35);
        const rb=rebound(g,o,d,.04);if(rb.off){putback=rb.p;continue}g.poss=d;return}}
    const made=rnd()<(fouled?mk*.42:mk);if(PC)pbRes(g,PC,made);const pts=type==="three"?3:2,hct=(made||!fouled)?hcUpdate(g,sh,made):"";
    if(made||!fouled){add(g,sh,"fga");g.tstat[o].fga++;if(type==="three"){add(g,sh,"tpa");g.tstat[o].tpa++}if(g.txt)g.lsh=sh.id;if(g.txt)g.shots.push([...shotSpot(g,o,type),made?1:0,o,sh.id]);zoneAdd(g,sh,type,made)}
    if(made){
      add(g,sh,"fgm");g.tstat[o].fgm++;if(type==="three"){add(g,sh,"tpm");g.tstat[o].tpm++}
      const pre=g.score[o]-g.score[d];score(g,o,pts,sh);
      if(buzzer&&g.clock<=0&&g.half>=2&&pre<=0&&g.score[o]>g.score[d])g.bzw={pid:sh.id,tid:o,opp:d};
      let ast=null;if(!(putback&&sh===putback)&&rnd()<(type==="three"?.82:type==="mid"?.42:.5)){const c=aO.pas.filter(x=>x[0]!==sh);if(c.length){ast=wpickP(c);add(g,ast,"ast")}}
      let and="";if(fouled){shootingFoul(g,d,sh);const r=freeThrows(g,o,d,sh,1,false);and=r.made?" AND ONE, and he converts!":" And one, but he misses the free throw."}
      if(g.txt){
        const dunk=type==="rim"&&!putback&&Sa.ath>=74&&rnd()<.35;
        let t=putback&&sh===putback?`${sh.n} with the putback`:pick(SHOT_TXT[dunk?"dunk":type])(sh);
        t+=ast?` (${ast.n} assist).`:".";t+=and+hct;
        const post=g.score[o]-g.score[d],bz=buzzer&&g.clock<=0;
        let big=(type==="three"&&cl)||(dunk&&rnd()<.4)||(!!and&&rnd()<.4);
        if(bz&&g.half>=2&&pre<=0&&post>0){t=`AT THE BUZZER! ${t} ${T(o).name} WIN IT!`;big=true}
        else if(bz)t=`Beats the buzzer: ${t}`;
        else if(cl&&g.clock<=30&&pre<=0&&post>0){t+=` ${T(o).abbr} take the lead with ${mmss(g.clock)} left!`;big=true}
        if(g.runMsg){t+=` ${g.runMsg}`;g.runMsg=null;big=true}
        say(g,t,big);
      }
      g.poss=d;return;
    }
    if(fouled){
      const f=shootingFoul(g,d,sh),r=freeThrows(g,o,d,sh,pts,false);
      say(g,`${f.n} fouls ${sh.n} on the ${type==="three"?"three-point try":"shot"}. ${r.made} of ${pts} at the line.`,false);
      if(r.missLast){const rb=rebound(g,o,d,-.15);if(rb.off){putback=rb.p;continue}}
      g.poss=d;return;
    }
    const rb=buzzer&&g.clock<=0?null:rebound(g,o,d,type==="three"?.02:0);
    if(g.txt){const miss=type==="three"?`${sh.n} misses from three`:type==="mid"?`${sh.n} misses the jumper`:`${sh.n} can't finish at the rim`;
      say(g,`${miss}.${rb?rb.off?` Offensive rebound, ${rb.p.n}.`:` ${rb.p.n} with the rebound.`:""}${hct}`,buzzer&&g.half>=2&&Math.abs(g.score[o]-g.score[d])<=3)}
    if(rb&&rb.off){putback=rb.p;continue}
    g.poss=d;return;
  }
  g.poss=d;
}

const atOf=(p,k)=>p&&p.at?(p.at[k]||0):0;
function endPeriod(g){
  creditMin(g,g.home);creditMin(g,g.away);
  if(g.half===1){
    g.half=2;g.clock=1200;g.fouls={[g.home]:0,[g.away]:0};g.poss=opp(g,g.tip);for(const id of [g.home,g.away])setLineup(g,id,true);
    say(g,`Halftime: ${T(g.home).abbr} ${g.score[g.home]}, ${T(g.away).abbr} ${g.score[g.away]}.`,true);return;
  }
  if(g.score[g.home]===g.score[g.away]){
    g.half++;g.clock=300;g.poss=rnd()<.5?g.home:g.away;for(const id of [g.home,g.away])setLineup(g,id);
    say(g,`Tied at ${g.score[g.home]}. ${g.half===3?"Overtime":`Overtime number ${g.half-2}`}!`,true);return;
  }
  g.over=true;const w=g.score[g.home]>g.score[g.away]?g.home:g.away;
  say(g,`FINAL${g.half>2?` (${periodName(g.half)})`:""}: ${T(w).name} win ${Math.max(g.score[g.home],g.score[g.away])}-${Math.min(g.score[g.home],g.score[g.away])}.`,true);
}
function step(g){if(g.over)return;if(g.clock<=0){endPeriod(g);return}possession(g)}
function gameScore(b){return b.pts+.4*b.fgm-.7*b.fga-.4*(b.fta-b.ftm)+.7*b.orb+.3*b.drb+b.stl+.7*b.ast+.7*b.blk-.4*b.pf-b.to}
function boxLine(b){const parts=[`${b.pts} pts`];const reb=b.orb+b.drb;if(reb>=5)parts.push(`${reb} reb`);if(b.ast>=4)parts.push(`${b.ast} ast`);if(b.blk>=3)parts.push(`${b.blk} blk`);if(b.stl>=3)parts.push(`${b.stl} stl`);if(b.tpm>=4)parts.push(`${b.tpm} threes`);return parts.join(", ")}
function finalizeGame(g){
  DCC=null;
  for(const pid in g.box){const p=PL[pid];if(!p)continue;const b=g.box[pid];if(b.min>0)p.s.g++;for(const k in b)p.s[k]=(p.s[k]||0)+Math.round(b[k])}
  for(const id of [g.home,g.away]){
    if(rnd()<.045*(id===S.user?1-.25*fac("med"):1)*(S.sliders&&S.phase!=="h2h"?slider("inj"):1)){
      const t=T(id),c=t.roster.filter(p=>!p.inj&&g.box[p.id]&&g.box[p.id].min>300&&!(p.star&&!(S.history||[]).length));if(!c.length)continue;
      const p=wpickP(c.map(p=>[p,g.box[p.id].min]));if(hasB(p,"iron")&&rnd()<.5)continue;p.inj=1+Math.floor(rnd()*(id===S.user?7-fac("med")*1.5:7));
      if(id===S.user)news(`Injury: ${p.pos} ${p.n} will miss ${p.inj} game${p.inj>1?"s":""}.`);
      else if(p.ovr>=86)wire("Injury",`${T(id).abbr} lose ${p.n} for ${p.inj} game${p.inj>1?"s":""}.`,p.id);
    }
  }
  const res={h:g.home,a:g.away,hs:g.score[g.home],as:g.score[g.away],ot:Math.max(0,g.half-2),bz:g.bzw||null,ej:g.ej||null,pbk:g.pbk||null};try{advAfter(g);pbAfter(res)}catch(e){}
  if(g.home===S.user||g.away===S.user){
    S.lastGame={home:g.home,away:g.away,neutral:g.neutral,label:g.label,type:g.type,score:{...g.score},box:g.box,ot:res.ot,tstat:g.tstat,shots:g.shots,lc:g.lc,lead:g.lead,
      plays:g.log.filter(l=>l.hl).map(l=>`${l.t} · ${l.txt}`).reverse().slice(-30),flow:g.flow};
  }
  let best=null;for(const pid in g.box){const b=g.box[pid],v=gameScore(b);if(!best||v>best.v)best={pid:+pid,v,line:boxLine(b),tid:T(g.home).roster.some(p=>p.id===+pid)?g.home:g.away,pts:b.pts}}
  if(best){best.opp=opp(g,best.tid);best.won=(best.tid===g.home)===(res.hs>res.as);roundLog().stars.push(best)}
  if(res.ot)roundLog().ot.push({...res});
  const riv=rivalryOf(g.home,g.away);
  if(riv&&(g.home===S.user||g.away===S.user)){const w=res.hs>res.as?g.home:g.away;S.rivRec=S.rivRec||{};const R=S.rivRec[riv]||(S.rivRec[riv]={w:0,l:0});w===S.user?R.w++:R.l++;news(w===S.user?`You won the ${riv} game!`:`${T(w).name} took the ${riv} game.`)}
  return res;
}
const gameKey=gm=>`${gm.h}-${gm.a}-${gm.label}`;
function roundLog(){return S.roundLog||(S.roundLog={stars:[],ot:[]})}
function simGame(gm){if(fastOK(gm))return finalizeGame(fastGame(gm));const g=newGame(gm,false);let n=0;while(!g.over&&n++<2000)step(g);return finalizeGame(g)}
function defendingChamp(){const h=(S.history||[]).at(-1);return !!h&&h.season===S.season-1&&h.champ===S.user}

// ===================== SEASON FLOW =====================
function currentGames(){
  if(S.phase==="regular")return S.schedule[S.day].map(([h,a,ev])=>({h,a,neutral:ev>0,type:"reg",label:ev?EVENTS[ev-1]:(T(h).conf===T(a).conf?CONFS[T(h).conf]:"Non-conference")}));
  if(S.phase==="ctourn")return S.ct.games;
  if(S.phase==="ncaa")return S.ncaa.cur||[];
  return [];
}
function roundName(){
  if(S.phase==="regular")return `Game ${S.day+1} of ${DAYS} · ${S.day<NC_DAYS?"Non-conference":"Conference play"}`;
  if(S.phase==="ctourn")return `Conference tournaments · ${["Quarterfinals","Semifinals","Finals"][S.ct.round]}`;
  if(S.phase==="selection")return "Selection Sunday";
  if(S.phase==="ncaa")return S.ncaa.champ!=null?"Season complete":`NCAA Tournament · ${NCAA_ROUNDS[S.ncaa.round]}`;
  return "Offseason";
}
function userGame(){return currentGames().find(g=>g.h===S.user||g.a===S.user)||null}
// Team ratings are cached for the length of a simulated day (they barely change mid-round).
function playRound(userRes){const oc=OVRC;OVRC=oc||new Map();try{return playRound0(userRes)}finally{OVRC=oc}}
function playRound0(userRes){
  secretReveal();
  S.schedLocked=true;if(!userGame()&&S.phase!=="offseason")pracRest();
  const games=currentGames(),before=rankIds().slice(0,25);
  for(const gm of games){
    const isU=userRes&&userRes.h===gm.h&&userRes.a===gm.a,pre=S.preRes&&S.preRes[gameKey(gm)];
    const r=isU?userRes:pre||simGame(gm);
    gm.hs=r.hs;gm.as=r.as;gm.ot=r.ot;gm.winner=r.hs>r.as?r.h:r.a;
    S.results.push({h:gm.h,a:gm.a,hs:r.hs,as:r.as,type:gm.type,label:gm.label,day:S.phase==="regular"?S.day:null,neutral:!!gm.neutral,ot:r.ot});
    GCTX=S.phase!=="h2h"&&(gm.h===S.user||gm.a===S.user)?gameCtx(gm):null;seriesNote(gm);gamedayResult(gm);if(r.bz)noteBuzzer(gm,r.bz);gameAch(gm);relAfterGame(gm);uniResult(gm);gm.bz=r.bz;ssAfter(gm);rivalAfter(gm);feedAfter(gm);mpAfter(gm);rivxNote(gm);trophyNote(gm);handshake(gm);stormAfter(gm);mediaStorm(gm);pressAfter(gm);demAfter(gm);ghostAfter(gm);techAfter(gm,r.ej);csAfter(gm);sportsAccounts(gm);superfanAfter(gm);nilAfter(gm);arcAfter(gm);revengeAfter(gm);tvAfter(gm);ballAfter(gm);fanAfter(gm);courtAfter(gm);GCTX=null;
    if(isSeniorNight(gm)){const sn=seniorsOf(T(S.user));news(`Senior Night: ${gm.winner===S.user?"a win to send off":"a tough loss for"} ${sn.length?sn.map(p=>p.n).join(", "):"the seniors"}.`)}
    const w=gm.winner,l=w===gm.h?gm.a:gm.h,up=ovr(T(w))<ovr(T(l))-5;
    S.mo=S.mo||{};S.mo[w]=clamp((S.mo[w]||0)*.6+1+(up?.5:0),-3,3);S.mo[l]=clamp((S.mo[l]||0)*.6-1,-3,3);
    const rl=rankOf(l),rw=rankOf(w);
    if(rl<=10&&rw>25&&gm.type!=="ncaa")wire("Upset",`Unranked ${T(w).name} knock off #${rl} ${T(l).name}, ${Math.max(r.hs,r.as)}-${Math.min(r.hs,r.as)}.`);
  }
  const L=roundLog();
  const top=L.stars.sort((a,b)=>b.v-a.v)[0];if(top&&top.pts>=30)wire("Star",`${PL[top.pid]?PL[top.pid].n:"A star"} (${T(top.tid).abbr}): ${top.line} vs ${T(top.opp).abbr}.`,top.pid);
  for(const t of S.teams)for(const p of t.roster)if(p.inj>0){p.inj--;if(!p.inj&&t.id===S.user)news(`${p.pos} ${p.n} is back from injury.`)}
  weekNote(games);S.roundLog=null;S.preRes={};RK.key=null;
  advancePhase(games);
  try{studentPregame();pollPregame();ssRankPost();rivalCountdown();debateAfter()}catch(e){}
  try{round18()}catch(e){}
  if(S.phase==="regular"&&S.day%2===0||S.phase!=="regular"){voteAP();if(S.phase==="regular"||S.phase==="selection")buildWeekly()}
  const now=rankIds().slice(0,25),newTop=now[0];if(before[0]!==undefined&&newTop!==before[0]&&S.phase!=="offseason")wire("No. 1",`${T(newTop).name} take over the top spot in the AP poll.`);
  S.tab="home";
}
function advancePhase(games){
  if(S.phase==="regular"){S.day++;if(S.day>=DAYS)setupCT();return}
  if(S.phase==="ctourn"){
    const C=S.ct;
    for(const b of C.br){if(C.round<b.start)continue;b.alive=b.alive.filter((id,i)=>{const gm=C.games.find(g=>(g.h===id||g.a===id)&&g.conf===b.conf);return !gm||gm.winner===id})}
    C.round++;
    if(C.round>=3){for(const b of C.br){b.champ=b.alive[0];if(b.champ===S.user)news(`You won the ${CONFS[b.conf]} Tournament! Automatic bid secured.`)}
      const mine=C.br.find(b=>b.conf===T(S.user).conf);if(mine&&mine.champ!==S.user)wire("Champions",`${T(mine.champ).name} win the ${CONFS[mine.conf]} Tournament.`);
      setupSelection();return}
    C.games=ctGames();return;
  }
  if(S.phase==="ncaa"){
    const N=S.ncaa,r=N.round;if(r===1)bcLock();N.games[r]=games.map(g=>({...g}));
    if(r===0){for(const g of games){const i=N.f64.indexOf(g.slot);N.f64[i]=g.winner}N.alive=N.f64.slice();N.alive0=N.alive.slice()}
    else{N.alive=N.alive.filter(id=>games.some(g=>g.winner===id))}
    for(const g of games){const w=g.winner,l=w===g.h?g.a:g.h,sw=N.seed[w],sl=N.seed[l];if(sw-sl>=5&&r>=1)wire("Upset",`No. ${sw} seed ${T(w).name} stun No. ${sl} ${T(l).name}, ${Math.max(g.hs,g.as)}-${Math.min(g.hs,g.as)}.`)}
    if(r>=1)cinderellaCheck(games,r);
    const out=games.find(g=>(g.h===S.user||g.a===S.user)&&g.winner!==S.user);if(out)news(`Your season ends in the ${NCAA_ROUNDS[r]} against ${T(out.winner).name}.`);
    if(r===6){N.champ=N.alive[0];N.cur=[];awardSeason();news(N.champ===S.user?`${T(S.user).name} are NATIONAL CHAMPIONS!`:`${T(N.champ).name} cut down the nets in ${N.site}.`);return}
    N.round++;N.cur=ncaaGames();return;
  }
}
// ---------- Conference tournaments ----------
function bracketOrder(seeds){return seeds.length===8?[0,7,3,4,1,6,2,5].map(i=>seeds[i]):seeds.length===4?[0,3,1,2].map(i=>seeds[i]):seeds.slice()}
function setupCT(){
  S.phase="ctourn";
  for(let c=0;c<CONFS.length;c++){const st=confStandings(c);if(!st.length)continue;S.regChamps=S.regChamps||{};S.regChamps[c]=st[0];
    if(st[0]===S.user)news(`You won the ${CONFS[c]} regular-season title!`)}
  S.ct={round:0,br:CONFS.map((c,ci)=>{const st=confStandings(ci),n=ctFit(ci,st.length),seeds=st.slice(0,n);return {conf:ci,seeds,alive:bracketOrder(seeds),start:3-Math.log2(n)}})};
  S.ct.games=ctGames();
  const mine=S.ct.br.find(b=>b.conf===T(S.user).conf);
  news(mine.seeds.includes(S.user)?`You're the No. ${mine.seeds.indexOf(S.user)+1} seed in the ${CONFS[mine.conf]} Tournament.`:`You missed the ${CONFS[T(S.user).conf]} Tournament field.`);
}
function ctGames(){
  const C=S.ct,out=[],rn=["Quarterfinal","Semifinal","Final"];
  for(const b of C.br){if(C.round<b.start)continue;for(let i=0;i+1<b.alive.length;i+=2){const x=b.alive[i],y=b.alive[i+1],sx=b.seeds.indexOf(x),sy=b.seeds.indexOf(y);const [h,a]=sx<=sy?[x,y]:[y,x];out.push({h,a,neutral:true,type:"ct",conf:b.conf,label:`${CONFS[b.conf]} Tournament ${rn[C.round]}`})}}
  return out;
}
// ---------- Selection Sunday & the bracket ----------
function projectField(useCT){
  const RD=rankData(),net=RD.netOrder;
  const autos=CONFS.map((c,i)=>{if(useCT&&S.ct&&S.ct.br[i].champ!=null)return S.ct.br[i].champ;const st=confStandings(i);return st[0]}).filter(x=>x!=null);
  const atl=net.filter(id=>!autos.includes(id)).slice(0,68-autos.length);
  const firstOut=net.filter(id=>!autos.includes(id)).slice(68-autos.length,68-autos.length+4);
  const lastIn=atl.slice(-4),lowAutos=autos.slice().sort((a,b)=>RD.netRank[b]-RD.netRank[a]).slice(0,4);
  const direct=net.filter(id=>(autos.includes(id)||atl.includes(id))&&!lastIn.includes(id)&&!lowAutos.includes(id));
  const lines=[];let k=0;
  for(let l=0;l<16;l++){
    if(l===10){lines.push([direct[k++],direct[k++],{pi:[lastIn[0],lastIn[3]]},{pi:[lastIn[1],lastIn[2]]}]);continue}
    if(l===15){const la=lowAutos.slice().sort((a,b)=>RD.netRank[a]-RD.netRank[b]);lines.push([direct[k++],direct[k++],{pi:[la[0],la[3]]},{pi:[la[1],la[2]]}]);continue}
    lines.push(direct.slice(k,k+4));k+=4;
  }
  return {lines,autos,lastIn,firstOut};
}
function setupSelection(){
  S.phase="selection";const F=projectField(true),N={season:S.season,seed:{},reg:{},f64:Array(64).fill(null),ff:[],games:[],round:0,alive:null,champ:null,
    site:(typeof FF66!=="undefined"&&FF66[S.season])||FF_SITES[((S.season-2027)%FF_SITES.length+FF_SITES.length)%FF_SITES.length],lastIn:F.lastIn,firstOut:F.firstOut,autos:F.autos};
  F.lines.forEach((line,l)=>{
    const order=l%2?[3,2,1,0]:[0,1,2,3];
    line.forEach((x,j)=>{const r=order[j],pos=r*16+SEED_ORDER.indexOf(l+1);
      if(x&&x.pi){const slot=-(N.ff.length+1);N.ff.push({h:x.pi[0],a:x.pi[1],slot,neutral:true,type:"ncaa",label:`First Four · Dayton`});N.f64[pos]=slot;for(const id of x.pi){N.seed[id]=l+1;N.reg[id]=r}}
      else if(x!=null){N.f64[pos]=x;N.seed[x]=l+1;N.reg[x]=r}});
  });
  S.ncaa=N;N.cur=N.ff.slice();
  const s=N.seed[S.user];
  news(s?`Selection Sunday: you're a No. ${s} seed in the ${REGIONS[N.reg[S.user]]} Region!`:`Selection Sunday: ${T(S.user).name} were left out of the NCAA Tournament.`);
  S.selShow={season:S.season,done:false};
}
function ncaaGames(){
  const N=S.ncaa,r=N.round,A=N.alive,out=[],per=r>=1&&r<=4?8>>(r-1):1;
  for(let i=0;i+1<A.length;i+=2){const gi=i/2,x=A[i],y=A[i+1],[h,a]=N.seed[x]<=N.seed[y]?[x,y]:[y,x];
    out.push({h,a,neutral:true,type:"ncaa",label:r<=4?`${NCAA_ROUNDS[r]} · ${REGIONS[Math.floor(gi/per)]} Region`:`${NCAA_ROUNDS[r]} · ${N.site}`})}
  return out;
}
function startTournament(){S.phase="ncaa";S.ncaa.round=0;S.ncaa.cur=S.ncaa.ff.slice();S.selShow.done=true}

// ---------- Awards ----------
function poyScore(p,tid){
  const s=p.s;if(s.g<Math.max(3,Math.floor(gamesPlayed(tid)*.6)))return -1;
  const g=s.g,ppg=s.pts/g,rpg=(s.orb+s.drb)/g,apg=s.ast/g,spg=s.stl/g,bpg=s.blk/g,ts=s.pts/Math.max(1,2*(s.fga+.44*s.fta));
  const rc=record(tid),wp=rc.w/Math.max(1,rc.w+rc.l);
  const hype=p.star&&!(S.history||[]).length?1.25:1;
  return (ppg*1.25+rpg*.55+apg*.8+(spg+bpg)*.9+(ts-.55)*30-s.to/g*.5+wp*10+[2,0,-3,-6][CONF_TIER[T(tid).conf]])*hype;
}
function gamesPlayed(tid){const e=recIdx().get(tid);return e?e.gp:0}
function perGame(p){const s=p.s,g=Math.max(1,s.g);return {ppg:s.pts/g,rpg:(s.orb+s.drb)/g,apg:s.ast/g,spg:s.stl/g,bpg:s.blk/g,mpg:s.min/60/g}}
function statLine(p){const s=p.s;if(!s.g)return "No games yet";const x=perGame(p);return `${f1(x.ppg)} ppg, ${f1(x.rpg)} rpg, ${f1(x.apg)} apg${s.fga?`, ${pct(s.fgm,s.fga)} FG%`:""}`}
function allPlayers(){const out=[];for(const t of S.teams)for(const p of t.roster)out.push([p,t]);return out}
// The award race is ranked across every player in the country; keep the ranking until another game is played.
let POYX={r:null,k:"",v:[]};
function poyWatch(n){const k=S.results.length+"|"+S.season+"|"+S.phase+"|"+S.day;if(POYX.r!==S.results||POYX.k!==k)POYX={r:S.results,k,v:allPlayers().map(([p,t])=>({p,t,v:poyScore(p,t.id)})).filter(x=>x.v>0).sort((a,b)=>b.v-a.v).slice(0,40)};return POYX.v.slice(0,n)}
function award(pid,txt){const p=PL[pid];if(p)(p.aw=p.aw||[]).push(txt)}
function awardSeason(){
  const w=poyWatch(15);
  S.poy=w.slice(0,5).map(x=>({name:x.p.n,pos:x.p.pos,team:x.t.id,line:statLine(x.p),pid:x.p.id}));
  S.aa=[w.slice(0,5),w.slice(5,10)].map(list=>list.map(x=>({name:x.p.n,pos:x.p.pos,team:x.t.id,line:statLine(x.p),pid:x.p.id})));
  S.poy.forEach((h,i)=>award(h.pid,i===0?`${S.season} National Player of the Year`:`${S.season} POY finalist`));
  S.aa[0].forEach(x=>award(x.pid,`${S.season} First-team All-American`));S.aa[1].forEach(x=>award(x.pid,`${S.season} Second-team All-American`));
  awardExtras();
  for(const p of T(S.ncaa.champ).roster)award(p.id,`${S.season} National Champion`);
  const top=S.poy[0];if(top)news(top.team===S.user?`Your ${top.pos} ${top.name} is the National Player of the Year!`:`${top.name} (${T(top.team).abbr}) wins National Player of the Year.`);
}
// ===================== FAST SIM FOR SMALL-SCHOOL GAMES =====================
// Games between two mid/low-major teams that don't involve you skip the possession-by-possession engine.
// The score comes from the same rating gap the full engine uses; box scores are shared out by minutes, usage and skills.
function fastOK(gm){
  if(S.phase==="h2h"||gm.h===S.user||gm.a===S.user||gm.type==="ncaa"||rivalryOf(gm.h,gm.a))return false;
  const th=CONF_TIER[T(gm.h).conf],ta=CONF_TIER[T(gm.a).conf];if(th>=2&&ta>=2)return true;
  // A big program against a small school: fast unless the big program is ranked.
  return gm.type==="reg"&&(th>=2||ta>=2)&&rankOf(th>=2?gm.a:gm.h)>25;
}
function fastGame(gm){
  const {h:home,a:away}=gm,g={home,away,neutral:!!gm.neutral,label:gm.label,type:gm.type,score:{},box:{},half:2,tstat:{},shots:[],lc:0,lead:{[home]:0,[away]:0},log:[],flow:[],bzw:null,ej:null};
  const em0=expMargin(home,away,gm.neutral),em=Math.abs(em0)>18?Math.sign(em0)*(18+(Math.abs(em0)-18)*.5):em0,mg=em+qnorm()*10.5,tot=clamp((146+qnorm()*13)*rulePts(),105,200);
  const want={[home]:Math.round((tot+mg)/2),[away]:Math.round((tot-mg)/2)};
  for(const id of [home,away]){
    const t=T(id),st=starters(t),bench=rotation(t).bench.slice(0,4),L=[...st.map(p=>[p,1500+qnorm()*120]),...bench.map((p,i)=>[p,[540,420,300,160][i]+qnorm()*60])];{const tm=L.reduce((s,[,x])=>s+Math.max(0,x),0)||1;L.forEach(e=>e[1]=Math.max(0,e[1])*12000/tm)}const m=L.reduce((a,[p])=>a+p.ovr,0)/Math.max(1,L.length);
    const W=L.map(([p,min])=>usageOf(p)*Math.exp(clamp(p.ovr-m,-15,11)/22)*Math.max(0,min)),sw=W.reduce((a,b)=>a+b,0)||1;const T_={fgm:0,fga:0,tpm:0,tpa:0,ftm:0,fta:0,reb:0,to:0};let pts=0;
    L.forEach(([p,min],i)=>{min=Math.max(0,min);const b={min,pts:0,fgm:0,fga:0,tpm:0,tpa:0,ftm:0,fta:0,orb:0,drb:0,ast:0,stl:0,blk:0,to:0,pf:0};
      const share=want[id]*W[i]/sw*(.8+Math.random()*.4),thr=clamp((.34+atOf(p,"thr")*.025+({C:-.2,PF:-.09,SF:0,SG:.05,PG:.04})[p.pos])*(S.sliders&&S.phase!=="h2h"?slider("three"):1),.02,.6);
      b.ftm=Math.round(share*.21*Math.random()*1.6);b.tpm=Math.max(0,Math.round((share-b.ftm)*thr/3));const two=Math.max(0,Math.round((share-b.ftm-3*b.tpm)/2));
      b.fgm=two+b.tpm;b.pts=2*two+3*b.tpm+b.ftm;b.tpa=Math.max(b.tpm,Math.round(b.tpm/(.31+Math.random()*.08)));b.fga=Math.max(b.fgm,b.tpa+Math.round(two/(.47+Math.random()*.08)));b.fta=Math.max(b.ftm,Math.round(b.ftm/.72));
      const mn=min/2400,rb=Math.max(1,attrVal(p,"reb")-35);b.drb=Math.round(mn*5.8*({C:1.25,PF:1.15,SF:.95,SG:.75,PG:.65})[p.pos]*Math.pow(rb/30,.55)*(.7+Math.random()*.6));b.orb=Math.round(b.drb*.5*Math.random()*1.4);
      b.ast=Math.round(mn*5.6*({PG:1.3,SG:1,SF:.8,PF:.6,C:.5})[p.pos]*Math.max(1,attrVal(p,"pas")-45)/30*(.6+Math.random()*.8));b.stl=Math.round(mn*2.15*Math.random()*1.4);b.blk=Math.round(mn*(p.pos==="C"||p.pos==="PF"?2.4:.6)*Math.random()*1.4);
      b.to=Math.round(mn*3.74*Math.random()*1.4);b.pf=Math.min(5,Math.round(mn*2.95*Math.random()*1.3));
      g.box[p.id]=b;pts+=b.pts;for(const k of ["fgm","fga","tpm","tpa","ftm","fta","to"])T_[k]+=b[k];T_.reb+=b.orb+b.drb});
    g.score[id]=pts;g.tstat[id]=T_;
  }
  if(g.score[home]===g.score[away]){g.half=3;const w=mg>=0?home:away,p=starters(T(w))[0];if(p&&g.box[p.id]){g.box[p.id].pts+=2;g.box[p.id].fgm++;g.box[p.id].fga++}g.score[w]+=2}
  const w=g.score[home]>g.score[away]?home:away;g.lead[w]=Math.abs(g.score[home]-g.score[away]);g.lead[opp(g,w)]=Math.floor(Math.random()*8);g.lc=Math.floor(Math.random()*6);g.over=true;
  return g;
}

// ===================== JOB SECURITY & CAROUSEL =====================
function expWins(id){const P=S.pre&&S.pre.season===S.season?S.pre:null;return P&&P.exp[id]!=null?P.exp[id]:gamesPlayed(id)*.5}
function ncaaWins(id){return S.results.filter(g=>g.type==="ncaa"&&g.label.indexOf("First Four")<0&&((g.h===id&&g.hs>g.as)||(g.a===id&&g.as>g.hs))).length}
function ncaaResult(id){
  const N=S.ncaa;if(!N||N.seed[id]==null)return null;if(N.champ===id)return "National champions";
  const gs=S.results.filter(g=>g.type==="ncaa"&&(g.h===id||g.a===id)),last=gs[gs.length-1];if(!last)return `No. ${N.seed[id]} seed`;
  const r=N.games.findIndex(rd=>rd&&rd.some(g=>g.h===last.h&&g.a===last.a));
  return `No. ${N.seed[id]} seed · lost in the ${NCAA_ROUNDS[Math.max(0,r)]}`;
}
function secDelta(id){
  const r=record(id),N=S.ncaa,w=ncaaWins(id),inT=N&&N.seed[id]!=null;
  // Athletic directors run out of patience: losing records and long tournament droughts cost you, expectations or not.
  let dry=inT?0:1;if(!inT)for(const h of (S.history||[]).slice().reverse()){if(h.team!==id||h.season>=S.season)continue;if(h.seed)break;dry++}
  return (r.w-expWins(id))*2.2+(inT?6:-3)+w*2.5+(N&&N.champ===id?10:0)+(S.ct&&S.ct.br[T(id).conf].champ===id?3:0)+(r.w<r.l?-4:0)-Math.max(0,dry-2)*3;
}
const secLabel=v=>v>=70?"Safe":v>=45?"Warm seat":v>=20?"Hot seat":"On the brink";
function runCarousel(){
  const u=S.user,J=S.job,me=T(u),before=J.sec,delta=secDelta(u),r=record(u),exp=expWins(u),tw=ncaaWins(u);
  J.sec=clamp(J.sec+delta,0,100);J.yrs++;
  const fired=(J.sec<15-buyoutShield()&&J.yrs>=2)||J.sec<5,moves=[];
  // Programs that missed expectations make a change.
  const openings=S.teams.filter(t=>t.id!==u&&record(t.id).w<expWins(t.id)-4&&rnd()<.55).map(t=>t.id);
  openings.forEach(id=>moves.push({tid:id,big:T(id).pres>=3.5,txt:`${T(id).name} fire their coach after a ${recStr(id)} season.`}));
  let offers=[];
  if(fired)offers=shuffle(S.teams.filter(t=>t.id!==u&&t.pres<=me.pres+.1).map(t=>t.id)).slice(0,3);
  else if(J.sec>=60){
    const n=r.w>=exp+4||tw>=3?3:r.w>=exp+2||tw>=1?2:J.sec>=85?1:0;
    offers=shuffle(openings.filter(id=>T(id).pres>me.pres+.2&&T(id).pres<=me.pres+1.8)).slice(0,n);
    if(offers.length<n){const poach=shuffle(S.teams.filter(t=>t.id!==u&&!openings.includes(t.id)&&t.pres>me.pres+.3&&t.pres<=me.pres+(tw>=3?2:1.2)).map(t=>t.id)).slice(0,n-offers.length);
      poach.forEach(id=>{offers.push(id);moves.push({tid:id,big:true,txt:`${T(id).name} part ways with their coach and call your agent.`})})}
  }
  return {before,after:J.sec,delta,fired,offers,moves,exp:Math.round(exp*10)/10,w:r.w,taken:undefined,stay:false};
}
function offerInfo(id){
  const t=T(id),me=T(S.user),go=[],stay=[];
  if(t.pres>me.pres+.2)go.push(`Bigger brand: ${starStr(presStars(t))} program`);
  if(CONF_TIER[t.conf]<CONF_TIER[me.conf])go.push(`Step up to the ${CONFS[t.conf]}`);
  if(ovr(t)>ovr(me))go.push(`More talent: ${ovr(t)} OVR roster vs your ${ovr(me)}`);
  if(t.hfa>me.hfa)go.push(`Louder building (crowd ${crowdOf(t)}/15 at ${t.arena})`);
  if(ovr(t)<ovr(me))stay.push(`Thinner roster (${ovr(t)} OVR)`);
  stay.push("You'd leave your facilities and recruits behind");
  if(S.job.sec>=70)stay.push("Your job is safe where you are");
  const yrs=4+Math.floor(t.pres),sal=(1+t.pres*1.1+(CONF_TIER[t.conf]===0?1.5:0)).toFixed(1);
  const pitch=pick([`We want to hang banners again, and we think you're the one to do it.`,`Our fans fill ${t.arena} every night. Give them a winner.`,`You'll have everything you need to recruit at the highest level.`]);
  return {yrs,sal,pitch,go:go.slice(0,3),stay:stay.slice(0,2)};
}
function takeJob(id){
  const C=S.off.car,old=T(S.user),nw=T(id);
  for(const i of old.openSlots||[]){const st=starsFor(old.pres);old.roster[i]=newPlayer(old.roster[i].pos,recruitOvr(st,old),0,st,null,old)}
  old.openSlots=[];const myPlan=old.plan;old.plan=aiPlan(old);old.depth=null;
  nw.plan=myPlan;nw.openSlots=[];
  C.moves.push({tid:old.id,big:true,txt:`${old.name} hire a new coach to replace you.`});
  S.user=id;S.job={sec:70,yrs:0};C.taken=id;S.off.board=[];unlock("newjob");S.lrLog=[];
  news(`You're the new head coach at ${nw.name}!`);buildPL();
}

// ===================== OFFSEASON =====================
const STAR_PTS={5:100,4:60,3:30,2:12};
function classRankings(mine,year){
  return S.teams.map(t=>{const c=t.id===S.user&&mine?mine:t.roster.filter(p=>year?newcomer(p,year):p.yr===0&&!p.tr),st={5:0,4:0,3:0,2:0};c.forEach(p=>st[p.st]++);
    const top=c.filter(p=>p.id).sort((a,b)=>rScore(b)-rScore(a))[0];
    return {tid:t.id,n:c.length,st,top:top?top.id:null,score:Math.round(c.reduce((s,p)=>s+STAR_PTS[p.st]*(1+(p.ovr-STAR_BASE[p.st])/25),0))}}).sort((a,b)=>b.score-a.score);
}
function beginOffseason(){
  earnBadges(false);
  const u=S.user,N=S.ncaa,rec=record(u),champ=N.champ===u,inT=N.seed[u]!=null,tw=ncaaWins(u),me=T(u);
  for(const t of S.teams)for(const p of t.roster){p.car=p.car||[];p.car.push({y:S.season,t:t.id,o:p.ovr,yr:p.yr,s:STATK.map(k=>p.s[k]||0)});if(p.car.length>5)p.car.splice(0,p.car.length-5)}
  const cr=confRec(u);
  S.history.push({team:u,season:S.season,w:rec.w,l:rec.l,cw:cr.w,cl:cr.l,rank:rankOf(u),net:netOf(u),seed:N.seed[u]||null,
    result:inT?ncaaResult(u):"Missed the NCAA Tournament",champ:N.champ,runner:(N.games[6]||[])[0]?[(N.games[6][0].h),(N.games[6][0].a)].find(x=>x!==N.champ):null,
    poy:S.poy&&S.poy[0]?{name:S.poy[0].name,team:S.poy[0].team}:null,confChamp:S.ct.br[me.conf].champ===u,regChamp:S.regChamps&&S.regChamps[me.conf]===u});
  S.yearbooks=(S.yearbooks||[]).concat(buildYearbook()).slice(-15);seasonAch();
  S.coach.pts+=1+Math.floor(rec.w/10)+(inT?1:0)+(tw>=3?1:0)+(champ?1:0);
  for(const t of S.teams){const r=record(t.id),wp=r.w/Math.max(1,r.w+r.l);t.pres=clamp(t.pres+(wp-.6)*.7+(N.seed[t.id]?.12:-.05)+ncaaWins(t.id)*.07+(N.champ===t.id?.3:0),presFloor(t),5)}
  const RA=runRealignment();
  // Departures: seniors graduate, stars leave early for the NBA, little-used players transfer.
  const departed=[],draft=[],twp=[];
  for(const t of S.teams){
    const leave=[],gp=Math.max(1,gamesPlayed(t.id)),mine=t.id===u,acad=mine?1-.25*fac("acad"):1;
    for(const p of t.roster){
      if(p.mp||(p.emmett&&!p.emMoved))continue;
      const early=[[86,.7],[84,.55],[82,.45]][p.yr];
      if(p.yr>=LASTYR()&&!p.medRS&&!p.rsNow)leave.push([p,"Graduated"]);
      else if((p.st===5&&p.yr<=1&&p.ovr>=(p.yr?83:80)&&rnd()<.5*acad)||(early&&p.ovr>=early[0]&&rnd()<early[1]*acad)){
        // Early entrants test the waters. Yours wait on your pitch; others pull out about a third of the time.
        if(mine){twp.push(p);draft.push({p,t,why:"Testing the waters",tw:true})}else if(rnd()>.3)leave.push([p,"Declared for the NBA draft"])}
      else if(mine&&p.yr<LASTYR()&&(p.rel??60)<35&&rnd()<(p.rel<25?.7:.35)*acad)leave.push([p,"Entered the transfer portal (unhappy)"]);
      else if(p.s.min/60/gp<8&&p.yr<LASTYR()&&!p.rsNow&&!p.medRS&&rnd()<.3*acad)leave.push([p,"Entered the transfer portal"]);
    }
    for(const [p,why] of leave){
      if(!why.startsWith("Entered")&&p.ovr>=79)draft.push({p,t,why});
      if(mine)departed.push({name:p.n,pos:p.pos,ovr:p.ovr,why,pid:p.id});
    }
    const gone=new Set(leave.map(x=>x[0])),slots=[];t.roster.forEach((p,i)=>{if(gone.has(p))slots.push(i)});
    for(const p of t.roster){
      if(gone.has(p))continue;
      let gr=([6,4,3][p.yr]??2)+(p.st-3)*.8+(mine?S.coach.dev*.4+(hasAbil("dev")?.6:0)+.3*fac("train")+(p.yr<=1&&S.prac?Math.min(1.5,S.prac.dev):0):dif().ai*.5)+mpGrowth(p)+normal()*1.6;
      // Gains shrink near the top of the scale, so only rare players reach the high 90s.
      if(gr>0)gr*=clamp((97-p.ovr)/18,.06,1);
      if(mine&&p.rel!=null)p.rel=Math.round(p.rel*.6+62*.4);
      p.ovr=clamp(Math.round(p.ovr+gr),40,99);p.inj=0;p.yr++;delete p.tr;
    }
    if(mine)t.openSlots=slots;
    else for(const i of slots){const st=starsFor(t.pres+dif().ai*.3);t.roster[i]=newPlayer(t.roster[i].pos,recruitOvr(st,t),0,st,null,t)}
  }
  emmettTransfer(departed);
  if(!S.mp)revengeMoves(departed);
  if(S.prac)S.prac.dev=0;
  draft.sort((a,b)=>b.p.ovr-a.p.ovr);
  const twList=twp.map(p=>{const k=draft.findIndex(d=>d.p===p);return {pid:p.id,proj:k>=0&&k<60?k+1:99,status:"testing",pitch:null}});
  for(let i=draft.length-1;i>=0;i--)if(draft[i].tw)draft.splice(i,1);
  draft.splice(60);
  draft.forEach((d,i)=>{d.p.draft={y:S.season,round:i<30?1:2,pick:i+1}});
  for(const d of departed){const p=PL[d.pid];if(p)S.alumni.push({id:p.id,eid:p.eid,n:p.n,pos:p.pos,no:p.no,ht:p.ht,st:p.st,ovr:p.ovr,car:p.car||[],aw:p.aw||[],left:d.why,draft:p.draft||null,until:S.season})}
  S.alumni=S.alumni.slice(-150);
  const myDraft=draft.map((d,i)=>({...d,pick:i+1})).filter(d=>d.t.id===u).map(d=>({name:d.p.n,pos:d.p.pos,round:d.p.draft.round,pick:d.pick}));
  const topDraft=draft.slice(0,10).map(d=>({name:d.p.n,pos:d.p.pos,tid:d.t.id,pick:draft.indexOf(d)+1,why:d.why}));
  const mmBank=(S.mm&&S.mm.season===S.season?S.mm.bank:0)+namingPts();
  const pts=mmBank+Math.max(5,Math.round((24+rec.w*.6+tw*1.5+(champ?4:0)+me.pres*2+3*fac("rec"))*(1+.15*S.coach.rec)*dif().pts*(isDem("ceo")?1.12:1)));
  S.off={step:"yearbook",tw:twList,realign:RA.moves,invite:RA.invite,shot:shotOfYear(),departed,draft:myDraft,topDraft,points:pts,portal:buildPortal(),portalSigned:0,pf:"All",
    board:me.openSlots.map(i=>({i,pos:me.roster[i].pos,signed:null,cands:boardStars().map(st=>makeProspect(me.roster[i].pos,st)).concat([makeVet(me.roster[i].pos,"juco"),makeVet(me.roster[i].pos,"intl")])}))};
  S.off.car=runCarousel();
  try{seasonEnd18()}catch(e){}
  S.phase="offseason";
}
// Elite recruits want minutes: interest drops when you're already stacked with blue-chippers at his spot.
function crowdPenalty(pos,st){
  if(st<4)return 0;const me=T(S.user),open=new Set(me.openSlots||[]);let same=0,fives=0;
  me.roster.forEach((p,i)=>{if(open.has(i)||p.yr>=LASTYR())return;if(p.pos===pos&&p.st>=4)same++;if(p.st===5)fives++});
  if(S.off&&S.off.board)for(const b of S.off.board)if(b.signed&&!b.signed.transfer){if(b.signed.pos===pos&&b.signed.st>=4)same++;if(b.signed.st===5)fives++}
  return same*.1+(st===5?fives*.05:0);
}
const REC_COST={5:18,4:10,3:4,2:0},REC_CAP={5:.72,4:.86,3:.97};
function prospectChance(pos,st){
  if(st===2)return 1;const me=T(S.user);
  return Math.round(clamp({5:.2,4:.38,3:.62}[st]+(me.pres-3)*.12+S.coach.rec*.05+fac("rec")*.04+demRec(st)+pitchBoost()+(ssHas("recruit")?.02:0)+folBoost()+nilBoost()+tvBoost()+townBoost()+celebBoost()+(hasAbil("magnet")?.06:0)+tierBoost()-crowdPenalty(pos,st),.04,REC_CAP[st])*100)/100;
}
function makeProspect(pos,st){
  const me=T(S.user),[a,b]=HT[pos];
  return prospectRegion(rivalTarget({pos,st,ar:Math.floor(rnd()*ARCH[pos].length),ht:a+Math.floor(rnd()*(b-a+1)),ovr:recruitOvr(st,me),n:genName(),chance:prospectChance(pos,st),cost:REC_COST[st],status:"open"}));
}
// Only some open spots draw a five-star at all, more often at bigger programs.
function boardStars(){const p5=clamp(.12+(T(S.user).pres-2.5)*.14,.04,.48);return rnd()<p5?[5,4,3,2]:[4,4,3,2]}
// Interest is re-checked after every signing, so stacking five-stars gets harder as you go.
function refreshInterest(){for(const b of S.off.board)if(!b.signed)for(const c of b.cands)if(c.status==="open"&&!c.kind)c.chance=Math.max(.03,prospectChance(c.pos,c.st)-(c.rv?.12:0)+(pipe(c.rg)?.03:0))}
const PORTAL_MIX={PG:6,SG:6,SF:5,PF:5,C:6},PORTAL_MAX=4;
const portalCost=o=>Math.max(2,Math.round((o-64)/2));
const portalPres=o=>o>=86?4:o>=82?3:o>=78?2:1;
// Real players leave AI programs and hit the portal with last season's stats.
function buildPortal(){
  const out=[];
  for(const pos in PORTAL_MIX)for(let k=0;k<PORTAL_MIX[pos];k++){
    const pool=[];for(const t of S.teams)if(t.id!==S.user)t.roster.forEach((p,i)=>{if(p.pos===pos&&!p.portal&&p.yr>=1&&p.yr<=LASTYR())pool.push([[t,p,i],Math.pow(Math.max(1,p.ovr-60),.9)*(p.ovr>=90?.3:1)])});
    if(!pool.length)break;
    const [t,p,i]=wpickP(pool);p.portal=true;
    out.push({p,from:t.id,line:statLine(p),pos,ovr:p.ovr,yr:p.yr,st:p.st,n:p.n,cost:portalCost(p.ovr),minPres:portalPres(p.ovr),status:"open"});
    const st=starsFor(t.pres);t.roster[i]=newPlayer(pos,recruitOvr(st,t),0,st,null,t);
  }
  for(const c of out)delete c.p.portal;
  return out.sort((a,b)=>b.ovr-a.ovr);
}
function placeLeftovers(){
  for(const c of S.off.portal){if(c.status!=="open")continue;const spots=[];
    for(const t of S.teams)if(t.id!==S.user&&t.id!==c.from)t.roster.forEach((p,i)=>{if(p.pos===c.pos&&p.ovr<c.ovr-2)spots.push([t,i])});
    if(!spots.length)continue;const [t,i]=pick(spots);c.p.no=freeNumber(t,c.p);c.p.tr=true;exMark(c.p,c.from);t.roster[i]=c.p;c.status="elsewhere";c.to=t.id}
}
function portalSign(i){
  const O=S.off,c=O.portal[i],me=T(S.user);
  if(c.status!=="open"||O.points<c.cost||O.portalSigned>=PORTAL_MAX+(ruleOn("portal")?1:0)||presStars(me)<c.minPres)return;
  const open=O.board.find(b=>!b.signed&&b.pos===c.pos),np=c.p;np.no=freeNumber(me,np);np.tr=true;exMark(np,c.from);
  if(open){me.roster[open.i]=np;open.signed={...c,transfer:true}}
  else{
    const same=me.roster.map((p,i)=>[p,i]).filter(([p,i])=>p.pos===c.pos&&!me.openSlots.includes(i)).sort((a,b)=>a[0].ovr-b[0].ovr)[0];
    if(!same||same[0].ovr>=c.ovr)return;
    news(`${same[0].pos} ${same[0].n} lost his spot in the rotation and transferred.`);me.roster[same[1]]=np;
  }
  O.points-=c.cost;O.portalSigned++;c.status="signed";
}
function offer(si,ci){
  const O=S.off,slot=O.board[si],c=slot.cands[ci];
  if(slot.signed||c.status!=="open"||O.points<c.cost)return;
  O.points-=c.cost;
  if(rnd()<c.chance){c.status="signed";slot.signed=c;refreshInterest()}else{c.status="lost";O.points+=Math.floor(c.cost/2);if(c.rv)rivalPoach(c)}
}
function finishSigning(){
  const me=T(S.user);placeLeftovers();if(!S.mp)for(const b of S.off.board)if(b.signed&&b.signed.rg)growFans(b.signed.rg,2);
  for(const slot of S.off.board){if(slot.signed&&slot.signed.transfer)continue;
    const c=slot.signed||makeProspect(slot.pos,3);const np=newPlayer(slot.pos,c.ovr,c.yr||0,c.st,c.ar,me);np.n=c.n;np.ht=c.ht;giveArch(np,c.ar);if(c.sec){np.sec=c.sec;np.walkon=c.sec.town}if(c.kind){np.from=c.from;np.kind=c.kind;np.flag=c.flag;np.joined=S.season+1}try{famSigned(np,slot.signed)}catch(e){}me.roster[slot.i]=np}
  me.openSlots=[];
  startSeason(S.season+1);
  const cr=S.classRank.list,myRank=S.classRank.myRank;if(myRank===1)unlock("topclass");
  feedSigning(myRank);news(`Your ${seasonLabel(S.season)} recruiting class ranks No. ${myRank} in the country. ${T(cr[0].tid).name} signed the top class.`);
}
function startSeason(year){
  S.season=year;S.day=0;S.phase="regular";S.results=[];S.ct=null;S.ncaa=null;S.poy=null;S.aa=null;S.off=null;S.news=S.news.slice(0,6);S.wire=[];S.lastGame=null;S.pv=null;S.tab="home";S.regChamps={};S.selShow=null;S.apWeek=0;S.weekly=null;S.wk=null;S.gd={};S.trash={};S.dpoy=null;S.froy=null;
  S.magIntro=year;S.schedLocked=false;S.mag=null;S.seniorDay=null;S.myEvent=null;S.talk=null;S.lrLog=[];S.ybView=null;S.bzz=(S.bzz||[]).filter(b=>b.season>=year-3);
  if(S.prac){S.prac.fat=15;S.prac.cond=clamp(S.prac.cond-15,30,100);S.prac.log=[];S.prac.done=null;S.prac.pb=null}
  for(const t of S.teams){t.depth=t.id===S.user?t.depth:null;for(const p of t.roster){p.s=blank();p.inj=0}if(t.id!==S.user)t.plan=aiPlan(t)}
  if(S.user!=null&&T(S.user).depth){const me=T(S.user);for(const pos in me.depth)me.depth[pos]=me.depth[pos].filter(id=>me.roster.some(p=>p.id===id))}
  S.schedule=makeSchedule();buildPL();RK.key=null;S.mo={};S.ap=null;voteAP();
  buildClassRank(year);
  try{hhApply()}catch(e){}
  S.pre=buildPreseason();
  news(`Welcome to the ${seasonLabel(year)} season. ${T(S.user).name} open at ${rankOf(S.user)<=25?"No. "+rankOf(S.user)+" in the AP poll":"unranked"}.`);
}
function buildPreseason(){
  const exp={},O={};for(const t of S.teams)O[t.id]=ovr(t);
  for(const t of S.teams){let e=0;for(const d of S.schedule)for(const [h,a,ev] of d){if(h===t.id)e+=winProb(h,a,ev>0);else if(a===t.id)e+=1-winProb(h,a,ev>0)}exp[t.id]=e}
  return {season:S.season,exp,O};
}
function newDynasty(userId){
  S={v:1,nextPid:1,view:"hub",tab:"home",user:userId,season:typeof start66==="function"?start66():2027,history:[],news:[],alumni:[],rivRec:{},job:{sec:70,yrs:0},firstTeam:userId,fac:{},diff:1,
    coach:{pts:2,off:0,def:0,rec:0,dev:0,sec:0,clutch:0},off:null,confirmReset:false,fix99:true};
  S.teams=TEAMS0.map(makeTeam);for(const t of S.teams){const r=t.roster.slice().sort((a,b)=>b.ovr-a.ovr);for(const p of r)p.no=-1;for(const p of r)p.no=freeNumber(t,p)}if(typeof realLoad64==="function")realLoad64();addSammy();addEmmett();if(typeof el5Start65==="function")el5Start65();crowdInit();earnBadges(true);S.bdInit=true;S.slot=pickSlot||1;
  startSeason(S.season);S.news=[];
  news(`You took the job at ${T(userId).name}. You have 2 coach skill points to spend.`);
}

// ===================== PERSISTENCE =====================
const KEY="cbb-dynasty-1";
const canGz=typeof CompressionStream!=="undefined"&&typeof DecompressionStream!=="undefined";
async function gz(str){const b=await new Response(new Blob([str]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer(),u=new Uint8Array(b);let out="";for(let i=0;i<u.length;i+=32768)out+=String.fromCharCode.apply(null,u.subarray(i,i+32768));return btoa(out)}
async function gunz(b64){const bin=atob(b64),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);return await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream("gzip"))).text()}
let saveChain=Promise.resolve(),saveErr=false,SAVED=null;
// Saving serializes the whole dynasty, which is slow on phones. Taps save a moment later in one batch,
// and anything pending is written right away when the app is hidden or closed.
let saveT=null;
function save(){if(saveT)return;saveT=setTimeout(()=>{saveT=null;if(S)saveNow()},650)}
function saveFlush(){if(saveT){clearTimeout(saveT);saveT=null;if(S)saveNow()}}
if(typeof addEventListener==="function")addEventListener("pagehide",saveFlush);document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden")saveFlush()});
function saveNow(){
  const json=JSON.stringify(S);
  const key=slotKey(S.slot||1);
  saveChain=saveChain.then(async()=>{try{localStorage.setItem(key,canGz?"gz:"+await gz(json):json);saveErr=false}catch(e){saveErr=true}const el=document.getElementById("saveWarn");if(el)el.hidden=!saveErr});
}
async function loadSaved(){try{const raw=localStorage.getItem(KEY);if(!raw)return null;const s=JSON.parse(raw.startsWith("gz:")?await gunz(raw.slice(3)):raw);return s&&s.v>=1?s:null}catch(e){return null}}

// After his freshman year at Wright State, Emmett Eyde moves to St. John's.
function emmettTransfer(departed){
  const from=S.teams.find(t=>t.abbr==="WRST"),to=S.teams.find(t=>t.abbr==="SJU");if(!from||!to)return;
  const i=from.roster.findIndex(p=>p.emmett&&!p.emMoved);if(i<0)return;const p=from.roster[i];if(p.yr!==1)return;
  const u=S.user;
  if(from.id===u){(from.openSlots=from.openSlots||[]).push(i);departed.push({name:p.n,pos:p.pos,ovr:p.ovr,why:"Transferred to St. John's",pid:p.id})}
  else from.roster[i]=newPlayer("PG",recruitOvr(starsFor(from.pres),from),0,3,null,from);
  let j=-1;
  if(to.id===u&&(to.openSlots||[]).length){const k=to.openSlots.findIndex(x=>to.roster[x].pos==="PG");const pick_=k>=0?k:0;j=to.openSlots[pick_];to.openSlots.splice(pick_,1)}
  if(j<0){let lo=999;to.roster.forEach((q,k)=>{if(q.pos==="PG"&&!q.star&&!q.mp&&q.ovr<lo){lo=q.ovr;j=k}});if(j<0)j=to.roster.length-1}
  p.emMoved=true;p.tr=true;p.no=to.roster.some(q=>q.no===3&&q!==to.roster[j])?freeNumber(to,p):3;to.roster[j]=p;
  if(to.depth&&to.depth.PG)to.depth.PG=[p.id,...to.depth.PG.filter(id=>id!==p.id)];
  if(from.id===u)from.roster[i]=newPlayer("PG",50,0,2,null,from);
  buildPL();
  news(`Emmett Eyde (${p.ovr} OVR PG) is transferring from Wright State to St. John's.`);
  wire("Portal",`Emmett Eyde, Wright State's freshman scoring machine, commits to St. John's.`,p.id);
  if(typeof post==="function")post({h:"@EmmettEyde3",n:"Emmett Eyde",v:true,txt:"Thank you Wright State for everything. New chapter. Queens, let's go. ❤️🏀 #SJU",tag:"Portal",viral:true,likes:typeof clout==="function"?clout(20):90000});
}

// ===================== SCHEDULE BUILDER =====================
// Before the opener you can swap non-conference opponents, flip home and away, and pick your Feast Week event.
const canEditSched=()=>S.phase==="regular"&&S.results.length===0&&!S.schedLocked;
function myPair(d){return S.schedule[d].find(p=>p[0]===S.user||p[1]===S.user)}
function playedSet(){const s=new Set();for(const d of S.schedule)for(const [h,a] of d)s.add(pairKey(h,a));return s}
function swapOptions(d){
  const u=S.user,cur=myPair(d);if(!cur)return [];
  const Z=cur[0]===u?cur[1]:cur[0];if(T(Z).conf===T(u).conf||rivalryOf(cur[0],cur[1]))return [];
  const played=playedSet(),out=[];
  for(const p of S.schedule[d]){const [h,a]=p;
    if(h===u||a===u||T(h).conf===T(a).conf||rivalryOf(h,a))continue;
    for(const [X,Y] of [[h,a],[a,h]]){
      if(T(X).conf===T(u).conf||played.has(pairKey(u,X))||T(Z).conf===T(Y).conf||played.has(pairKey(Z,Y)))continue;
      out.push({X,Y,p});
    }
  }
  return out;
}
function doSwap(d,X,quiet){
  const o=swapOptions(d).find(x=>x.X===X);if(!o)return;
  const u=S.user,day=S.schedule[d],ci=day.indexOf(myPair(d)),cur=day[ci],Z=cur[0]===u?cur[1]:cur[0],oi=day.indexOf(o.p);
  day[ci]=cur[0]===u?[u,X,cur[2]]:[X,u,cur[2]];day[oi]=rnd()<.5?[Z,o.Y,o.p[2]]:[o.Y,Z,o.p[2]];
  if(!quiet)refreshSchedule();
}
function refreshSchedule(){RK.key=null;S.pre=buildPreseason();S.seniorDay=null}
function toggleHome(d){const day=S.schedule[d],i=day.indexOf(myPair(d));if(day[i][2])return;day[i]=[day[i][1],day[i][0],0];refreshSchedule()}
function setEvent(k){for(const d of EVENT_DAYS){const p=myPair(d);if(p&&p[2])p[2]=k+1}S.myEvent=k}
function autoSchedule(mode){
  const u=S.user,mine=ovr(T(u)),targets=[mine-4,mine-12,mine-22];let slot=0;
  for(let d=0;d<NC_DAYS;d++){
    const cur=myPair(d);if(!cur)continue;const Z=cur[0]===u?cur[1]:cur[0];
    if(T(Z).conf===T(u).conf||rivalryOf(cur[0],cur[1]))continue;
    const all=[Z,...swapOptions(d).map(o=>o.X)],tg=targets[slot++%3];
    const sc=x=>{const o=ovr(T(x));return mode==="easy"?-o:mode==="hard"?o:-Math.abs(o-tg)};
    const best=all.sort((a,b)=>sc(b)-sc(a))[0];if(best!==Z)doSwap(d,best,true);
    if(mode==="easy"){const day=S.schedule[d],i=day.indexOf(myPair(d));if(!day[i][2]&&day[i][0]!==u)day[i]=[u,day[i][0],0]}
  }
  refreshSchedule();
}
function schedEditor(){
  if(!canEditSched())return "";
  const u=S.user,me=ovr(T(u)),RD=rankData();
  const rows=[...Array(NC_DAYS).keys()].map(d=>{
    const cur=myPair(d);if(!cur)return "";const home=cur[0]===u,Z=home?cur[1]:cur[0],riv=rivalryOf(cur[0],cur[1]),ev=cur[2];
    const opts=riv?[]:swapOptions(d).sort((a,b)=>ovr(T(b.X))-ovr(T(a.X)));
    const label=x=>`${T(x).name} (${ovr(T(x))} OVR · ${CONFS[T(x).conf]})`;
    return `<div class="srow"><span class="num muted">${esc(fmtDate(dayDate(d)))}</span>
      ${riv?`<span><b>${esc(T(Z).name)}</b> <span class="tag amber">${esc(riv)} · locked</span></span>`:
        `<select id="sw-${d}" aria-label="Opponent on ${esc(fmtDate(dayDate(d)))}"><option value="${Z}" selected>${esc(label(Z))}</option>${opts.map(o=>`<option value="${o.X}">${esc(label(o.X))}</option>`).join("")}</select>`}
      ${ev?`<span class="tag">Neutral</span>`:`<button class="small-btn" data-act="homeAway" data-w="${d}" ${riv?"disabled":""}>${home?"Home":"Away"}</button>`}</div>`}).join("");
  const evK=S.myEvent??((myPair(EVENT_DAYS[0])||[])[2]||1)-1;
  return `<div class="panel" data-c="amber"><h3>Build your non-conference schedule</h3>
    <p class="muted" style="font-size:13.5px">Conference games are set. Before the opener you can pick your non-conference opponents and where you play them. Tough games help your NET and seed but cost wins. Buy games at home pad the record.</p>
    <div class="row"><span class="muted">Auto-build:</span><button class="small-btn" data-act="autoSched" data-m="easy">Cupcakes</button><button class="small-btn" data-act="autoSched" data-m="balanced">Balanced</button><button class="small-btn" data-act="autoSched" data-m="hard">Gauntlet</button></div>
    <div><span class="eyebrow">Feast Week event</span><div class="aggr" style="margin-top:6px">${EVENTS.slice(0,9).map((e,i)=>`<button class="tab ${evK===i?"on":""}" data-act="event" data-k="${i}">${esc(e)}</button>`).join("")}</div></div>
    <div class="sched">${rows}</div>
    <p class="num">Projected wins: <b style="color:var(--amber)">${f1(S.pre.exp[u])}</b> of ${S.schedule.filter((x,d)=>myPair(d)).length} · Schedule strength No. ${sosR(u)} of ${S.teams.length} (non-conference No. ${sosR(u,"nc")}) · Your OVR ${me}</p></div>`;
}
function preSchedStep(){
  const u=S.user,full=S.schedule.map((d,i)=>{const p=myPair(i);if(!p)return "";const o=p[0]===u?p[1]:p[0];
    return `<div class="${i<NC_DAYS?"nc":""}"><span class="wk">${esc(fmtDate(dayDate(i)))}</span>${badge(T(o))}<span class="nm2">${p[2]?"vs":p[0]===u?"vs":"at"} ${esc(T(o).name)}</span></div>`}).join("");
  return `<div class="pre-step"><div class="eyebrow">Preseason · ${seasonLabel(S.season)}</div><h2 style="font-size:clamp(24px,6vw,34px)">Set your schedule</h2>
    ${schedEditor()}${hhHTML()}
    <div class="panel"><h3>Your full schedule</h3><div class="fullsched">${full}</div></div>
    <div class="row" style="justify-content:center"><button class="btn big" data-act="lockSched">Lock in schedule</button></div></div>`;
}
// The last home game of the regular season is Senior Night.
function seniorDay(){
  if(S.seniorDay&&S.seniorDay.season===S.season&&S.seniorDay.u===S.user)return S.seniorDay.d;
  let d=-1;for(let i=DAYS-1;i>=NC_DAYS;i--){const p=myPair(i);if(p&&p[0]===S.user&&!p[2]){d=i;break}}
  S.seniorDay={season:S.season,u:S.user,d};return d;
}
const isSeniorNight=gm=>S.phase==="regular"&&gm&&gm.h===S.user&&S.day===seniorDay();
const seniorsOf=t=>t.roster.filter(p=>p.yr===LASTYR());

// ===================== PRESEASON MAGAZINE =====================
const MAG_TITLE="Hoops Preview";
function american(p){if(p>=.5)return "-"+Math.round(p/(1-p)*100);const v=(1-p)/p*100;return "+"+(v>1000?Math.round(v/100)*100:Math.round(v/25)*25)}
function teamBlurb(id){
  const t=T(id),u=units(t),keys=["PG","SG","SF","PF","C"],best=keys.reduce((a,b)=>u[b]>u[a]?b:a),worst=keys.reduce((a,b)=>u[b]<u[a]?b:a);
  const star=t.roster.slice().sort((a,b)=>b.ovr-a.ovr)[0];
  return {star,best,worst,txt:`${star.n} (${star.pos}, ${YRS[star.yr]}) leads the way. Strength: ${POS_NAME[best].toLowerCase()} (${u[best]}). Question mark: ${POS_NAME[worst].toLowerCase()} (${u[worst]})${u.BN>=ovr(t)-4?". A deep bench.":u.BN<ovr(t)-10?". Thin bench.":"."}`};
}
function magData(){
  if(S.mag&&S.mag.season===S.season&&S.mag.u===S.user&&S.mag.n===S.results.length)return S.mag;
  const ids=S.teams.map(t=>t.id),O={};ids.forEach(i=>O[i]=ovr(T(i)));
  const top25=rankIds().slice(0,25);
  const players=allPlayers();
  const poyC=players.map(([p,t])=>({pid:p.id,tid:t.id,v:p.ovr*.8+usageOf(p)*6+(O[t.id]-75)*.25+(p.star&&!(S.history||[]).length?6:0)})).sort((a,b)=>b.v-a.v).slice(0,40);
  const z=poyC.reduce((s,c)=>s+Math.exp(c.v/1.6),0);
  const poy=poyC.slice(0,10).map(c=>({...c,odds:american(Math.exp(c.v/1.6)/z)}));
  const aa=poyC.slice(0,10).map(c=>({pid:c.pid,tid:c.tid}));
  const fresh=players.filter(([p])=>p.yr===0).sort((a,b)=>b[0].ovr-a[0].ovr||b[0].st-a[0].st).slice(0,8).map(([p,t])=>({pid:p.id,tid:t.id}));
  const confs=CONFS.map((c,i)=>({c,i,order:ids.filter(id=>T(id).conf===i).sort((a,b)=>O[b]-O[a])}));
  const goty=[];S.schedule.forEach((d,di)=>d.forEach(([h,a,ev])=>{const riv=rivalryOf(h,a);goty.push({di,h,a,ev,riv,v:O[h]+O[a]-Math.abs(O[h]-O[a])*.5+(riv?5:0)})}));goty.sort((a,b)=>b.v-a.v);
  const venues=S.teams.slice().sort((a,b)=>b.hfa-a.hfa||b.cap-a.cap).slice(0,8).map(t=>t.id);
  const u=S.user,F=projectField(false),seedOf={};F.lines.forEach((l,i)=>l.forEach(x=>{if(x&&x.pi)x.pi.forEach(id=>seedOf[id]=i+1);else if(x!=null)seedOf[x]=i+1}));
  const myConf=confs[T(u).conf],mySched=S.schedule.map(d=>d.find(p=>p[0]===u||p[1]===u)).filter(Boolean).map(([h,a,ev])=>({o:h===u?a:h,home:h===u,ev}));
  const tough=mySched.slice().sort((x,y)=>(O[y.o]+(y.home?0:3))-(O[x.o]+(x.home?0:3))).slice(0,4);
  const unders=ids.filter(id=>CONF_TIER[T(id).conf]>=1).sort((a,b)=>O[b]-O[a]).slice(0,5);
  S.mag={season:S.season,u,n:S.results.length,top25,poy,aa,fresh,confs,goty:goty.slice(0,8),venues,seedOf,
    me:{rank:rankOf(u),proj:S.pre.exp[u],games:mySched.length,confSpot:myConf.order.indexOf(u)+1,seed:seedOf[u]||null,tough,blurb:teamBlurb(u)},unders};
  return S.mag;
}
function magHeadline(M){const r=M.me.rank;return r<=4?"Final Four or bust":r<=12?"Built for a deep March run":r<=25?"Ready to dance":M.me.seed?"Bubble team with upside":M.me.confSpot<=2?`Chasing a ${CONFS[T(S.user).conf]} crown`:"Building something"}
function magCover(M){
  const me=T(S.user),b=M.me.blurb,st=b.star,no1=T(M.top25[0]),p1=PL[M.poy[0].pid];
  return `<div class="mag-cover" style="--c1:${me.c1};--c2:${me.c2}"><div class="mc-num" aria-hidden="true">${st.no}</div>
    <div class="mc-top"><span class="mc-mast">${MAG_TITLE}</span><span class="mc-issue">${seasonLabel(S.season)} College Basketball Preview</span></div>
    <div class="mc-body">
      <div class="mc-lines"><div><b>No. 1: ${esc(no1.name)}</b><span>Our preseason pick to cut down the nets</span></div>
        <div><b>${esc(p1?p1.n:"")}</b><span>Player of the Year favorite (${esc(T(M.poy[0].tid).abbr)})</span></div>
        <div><b>${S.teams.length} teams ranked</b><span>Every conference picked, top 25 inside</span></div></div>
      <div class="mc-star"><span class="mc-kick">Cover story</span><span class="mc-name">${esc(st.n)}</span><span class="mc-sub">#${st.no} · ${POS_NAME[st.pos]} · ${esc(me.name)}</span><span class="mc-head">${esc(magHeadline(M))}</span></div>
    </div>
    <div class="mc-foot"><span>${esc(me.name)} ${M.me.rank<=25?`· Preseason No. ${M.me.rank}`:"· Unranked"}</span><span>${M.me.seed?`Projected No. ${M.me.seed} seed`:"Outside the projected field"}</span><i class="mc-bar" aria-hidden="true"></i></div></div>`;
}
function renderMagIntro(){
  const M=magData();
  app.innerHTML=`<div class="mag-intro"><div class="eyebrow">The preseason magazine is out</div><h1 style="font-size:clamp(26px,6vw,40px)">Your ${seasonLabel(S.season)} preview</h1></div>
    ${magCover(M)}
    <div class="row" style="justify-content:center"><button class="btn big" data-act="magRead">Read the magazine</button><button class="btn ghost big" data-act="magDone">Skip to the season</button></div>`;
}
function tabPreseason(){
  const M=magData(),me=T(S.user),pn=pid=>PL[pid]?plink(pid,PL[pid].n):"";
  const sec=(id,k,t)=>`<div class="mag-h" id="mag-${id}"><span>${k}</span><h2>${t}</h2></div>`;
  return `${magCover(M)}
  <div class="mag-toc">${[["you","Your team"],["top25","Top 25"],["poy","POY odds"],["aa","All-America"],["confs","Conferences"],["fresh","Freshmen"],["games","Must-watch games"],["arenas","Toughest arenas"]].map(([k,l],i)=>`<button data-act="jump" data-id="mag-${k}"><i>${i+1}</i>${l}</button>`).join("")}</div>
  ${sec("you","Cover story",esc(me.name))}
  <div class="panel" data-c="amber"><p style="font-size:16px">${esc(M.me.blurb.txt)}</p>
    <div class="statgrid"><div><span class="big">${M.me.rank<=25?"#"+M.me.rank:"NR"}</span><span>Preseason AP</span></div><div><span class="big">${f1(M.me.proj)}</span><span>Projected wins of ${M.me.games}</span></div>
      <div><span class="big">${ordinal(M.me.confSpot)}</span><span>Picked in the ${esc(CONFS[me.conf])}</span></div><div><span class="big">${M.me.seed?M.me.seed:"—"}</span><span>Projected seed</span></div></div>
    <h3>Circle these dates</h3><div class="tw"><table class="tbl"><tbody>${M.me.tough.map(g=>`<tr><td>${g.ev?"vs":g.home?"vs":"at"} ${teamCell(g.o)}</td><td class="n">${ovr(T(g.o))} OVR</td></tr>`).join("")}</tbody></table></div></div>
  ${sec("top25","Rankings","Preseason Top 25")}
  <div class="t10">${M.top25.map((id,i)=>{const t=T(id),b=teamBlurb(id);return `<div class="tcard ${id===S.user?"me":""}" style="--c1:${t.c1}"><span class="tr">${i+1}</span><div class="th">${badge(t)}<b>${esc(t.name)}</b><span class="sub">${esc(CONFS[t.conf])} · ${ovr(t)} OVR</span></div><p>${esc(b.txt)}</p></div>`}).join("")}</div>
  ${sec("poy","The race","Player of the Year odds")}
  <div class="panel"><div class="tw"><table class="tbl"><tbody>${M.poy.map((c,i)=>`<tr class="${c.tid===S.user?"me":""}"><td class="n">${i+1}</td><td>${pn(c.pid)} <span class="sub">${PL[c.pid]?PL[c.pid].pos:""} · ${esc(T(c.tid).abbr)}</span></td><td class="n"><b>${c.odds}</b></td></tr>`).join("")}</tbody></table></div></div>
  ${sec("aa","Honors","Preseason All-America")}
  <div class="aa">${M.aa.map((c,i)=>{const p=PL[c.pid],t=T(c.tid);return p?`<div class="aac ${c.tid===S.user?"me":""}" style="--c1:${t.c1}"><span class="ap">${i<5?"First team":"Second team"} · ${p.pos}</span><b>${pn(c.pid)}</b><span class="sub">${esc(t.name)} · ${YRS[p.yr]} · ${htStr(p.ht)} · ${p.ovr} OVR</span></div>`:""}).join("")}</div>
  ${sec("confs","Predictions","Conference picks")}
  <div class="confs">${M.confs.map(c=>`<div class="panel"><h3>${esc(c.c)}</h3><ol>${c.order.slice(0,5).map(id=>`<li class="${id===S.user?"me":""}">${esc(T(id).name)}</li>`).join("")}</ol>${c.order.includes(S.user)&&c.order.indexOf(S.user)>=5?`<p class="sub">${esc(me.name)}: picked ${ordinal(c.order.indexOf(S.user)+1)}</p>`:""}</div>`).join("")}</div>
  ${sec("fresh","Newcomers","Freshmen to watch")}
  <div class="aa">${M.fresh.map(c=>{const p=PL[c.pid],t=T(c.tid);return p?`<div class="aac ${c.tid===S.user?"me":""}" style="--c1:${t.c1}"><span class="ap">${"★".repeat(p.st)} · ${p.pos}</span><b>${pn(c.pid)}</b><span class="sub">${esc(t.name)} · ${esc(archName(p))} · ${p.ovr} OVR</span></div>`:""}).join("")}</div>
  ${sec("games","Schedule","Must-watch games")}
  <div class="panel"><div class="tw"><table class="tbl"><tbody>${M.goty.map(g=>`<tr class="${g.h===S.user||g.a===S.user?"me":""}"><td class="sub">${esc(fmtDate(dayDate(g.di)))}</td><td>${esc(T(g.a).name)} ${g.ev?"vs":"at"} ${esc(T(g.h).name)}</td><td class="sub">${g.riv?esc(g.riv):g.ev?esc(EVENTS[g.ev-1]):""}</td></tr>`).join("")}</tbody></table></div></div>
  ${sec("arenas","Road trips","Toughest places to play")}
  <div class="panel"><div class="tw"><table class="tbl"><tbody>${M.venues.map((id,i)=>`<tr class="${id===S.user?"me":""}"><td class="n">${i+1}</td><td>${teamCell(id)}</td><td class="sub">${esc(T(id).arena)}</td><td class="n">${T(id).cap.toLocaleString("en-US")}</td></tr>`).join("")}</tbody></table></div>
    <p class="muted" style="font-size:13px">Sleepers outside the high-majors: ${M.unders.map(id=>esc(T(id).name)).join(", ")}.</p></div>`;
}

// ===================== LOCKER ROOM =====================
const PERS={leader:["Leader","Lifts everyone around him. Loves being challenged."],grinder:["Grinder","Just wants to work. Challenges fire him up; praise barely registers."],
  diva:["Diva","Needs the spotlight. Loves praise, hates the bench."],quiet:["Quiet","Keeps to himself. Takes criticism hard."],
  hothead:["Hothead","Plays with fire. Challenge him and it could go either way."],team:["Team-first","Easy to coach. Happy as long as the team wins."]};
const PERS_K=Object.keys(PERS);
function relInit(p){if(!p.per)p.per=wpickP([["leader",1],["grinder",1.4],["diva",.9],["quiet",1],["hothead",.8],["team",1.6]]);if(p.rel==null)p.rel=Math.round(58+rnd()*20);return p}
const relLabel=r=>r>=85?"Thrilled":r>=65?"Happy":r>=45?"Content":r>=25?"Frustrated":"Wants out";
const relIcon=r=>r>=85?"🤩":r>=65?"🙂":r>=45?"😐":r>=25?"😠":"🧳";
const relColor=r=>r>=65?"var(--good)":r>=45?"var(--amber)":"var(--bad)";
function relAdj(p,v){relInit(p);p.rel=clamp(Math.round(p.rel+v),0,100)}
function relLog(txt){S.lrLog=S.lrLog||[];S.lrLog.unshift({txt,k:dayKey()});if(S.lrLog.length>14)S.lrLog.pop()}
// Players expect a role that matches their rating on this roster.
function expectedRole(t,p){const r=t.roster.slice().sort((a,b)=>b.ovr-a.ovr).indexOf(p);return r<5?"starter":r<8?"rotation":"bench"}
function myRotation(){const t=T(S.user);return t.roster.slice().sort((a,b)=>b.ovr-a.ovr).slice(0,8)}
function talkKey(){return S.phase+(S.phase==="regular"?S.day:S.phase==="ctourn"?S.ct.round:S.phase==="ncaa"?S.ncaa.round:"")}
const TALKS_PER_GAME=8;
function talksLeft(){if(!S.talk||S.talk.k!==talkKey())S.talk={k:talkKey(),left:TALKS_PER_GAME,max:TALKS_PER_GAME};else if(S.talk.max!==TALKS_PER_GAME){S.talk.left+=TALKS_PER_GAME-2;S.talk.max=TALKS_PER_GAME}return S.talk.left}
const TALK={praise:"Praise",challenge:"Challenge",promise:"Promise minutes"};
function doTalk(p,k){
  relInit(p);const per=p.per;let v=0,msg="";
  if(k==="praise"){v={diva:8,quiet:7,grinder:2,leader:4,hothead:4,team:4}[per];msg=`You praised ${p.n}.`}
  else if(k==="challenge"){if(per==="hothead"){v=rnd()<.5?9:-9;msg=v>0?`${p.n} took the challenge and lit up practice.`:`${p.n} blew up at you after the challenge.`}else{v={leader:7,grinder:8,diva:-4,quiet:-7,team:3}[per];msg=`You challenged ${p.n}.`}}
  else{v=10;p.promise=true;msg=`You promised ${p.n} more minutes. He expects 20 next game.`}
  relAdj(p,v);relLog(`${msg} ${v>=0?"+":""}${v} (${relLabel(p.rel)}).`);
  if(per==="leader"&&k==="challenge")for(const q of myRotation())if(q!==p)relAdj(q,1);
}
function relAfterGame(gm){
  const u=S.user;if(gm.h!==u&&gm.a!==u)return;const L=S.lastGame,t=T(u),won=gm.winner===u;if(!L)return;
  for(const p of t.roster){
    relInit(p);if(p.inj)continue;const min=((L.box[p.id]||{}).min||0)/60,role=expectedRole(t,p),b=L.box[p.id]||{};
    let v=won?1:-1;
    if(p.per==="team")v*=2;if(p.per==="hothead"&&!won)v-=1;
    if(role==="starter"&&min<20)v-=p.per==="diva"?5:3;else if(role==="rotation"&&min<10)v-=p.per==="diva"?4:2;
    if(b.pts>=20)v+=p.per==="diva"?3:2;
    if(p.promise){if(min<20){v-=15;relLog(`${p.n} only played ${Math.round(min)} minutes after you promised him more. He's furious.`)}else{v+=4;relLog(`${p.n} got his minutes, as promised.`)}p.promise=false}
    relAdj(p,v);
  }
}
function lockerTab(){
  const t=T(S.user),left=S.phase==="offseason"?0:talksLeft(),rows=t.roster.slice().sort((a,b)=>b.ovr-a.ovr).map(relInit);
  const moods=rows.reduce((m,p)=>{const k=p.rel>=65?"happy":p.rel>=45?"ok":"unhappy";m[k]++;return m},{happy:0,ok:0,unhappy:0});
  return `<div class="lr-head" style="--c1:${t.c1}"><div class="lr-moods"><div><b class="num" style="color:var(--good)">${moods.happy}</b><span>Happy</span></div><div><b class="num" style="color:var(--amber)">${moods.ok}</b><span>Content</span></div><div><b class="num" style="color:var(--bad)">${moods.unhappy}</b><span>Unhappy</span></div></div>
    <div class="lr-info"><div class="eyebrow">Locker room</div><p>Every player has a personality and a mood. Players who don't get the role they expect get frustrated, and unhappy players can hit the transfer portal in the offseason. Use your talks to keep them on board.</p>
    <div class="lr-talks">${[...Array(TALKS_PER_GAME).keys()].map(i=>`<i class="${i<left?"on":""}"></i>`).join("")}<span>${left} talk${left===1?"":"s"} left before the next game</span></div></div></div>
  <div class="panel"><h3>Players</h3>${rows.map(p=>{const role=expectedRole(t,p),risk=p.rel<35;return `<div class="lr-row ${risk?"risk":""}">
    <div class="lr-who"><span class="lr-ic" aria-hidden="true">${relIcon(p.rel)}</span><div><b>${plink(p.id,p.n)}</b><small>${p.pos} · ${YRS[p.yr]} · ${p.ovr} OVR · ${PERS[p.per][0]} · expects ${role==="starter"?"to start":role==="rotation"?"real minutes":"a bench role"}</small></div></div>
    <div class="lr-meter"><div class="lr-bar"><i style="width:${p.rel}%;background:${relColor(p.rel)}"></i></div><small>${relLabel(p.rel)} · ${p.rel}${p.promise?' · <span class="tag amber">Promised minutes</span>':""}${risk&&p.yr<3?' · <span class="tag bad">Transfer risk</span>':""}</small></div>
    <div class="lr-btns">${Object.entries(TALK).map(([k,l])=>`<button class="small-btn" data-act="talk" data-id="${p.id}" data-k="${k}" ${left<1||(k==="promise"&&p.promise)?"disabled":""}>${l}</button>`).join("")}</div></div>`}).join("")}
    <p class="muted" style="font-size:13px">${Object.values(PERS).map(([n,d])=>`<b>${n}</b>: ${d}`).join(" ")}</p></div>
  ${(S.lrLog||[]).length?`<div class="panel"><h3>Locker room log</h3><div class="news">${S.lrLog.map(l=>`<div>${esc(l.txt)}</div>`).join("")}</div></div>`:""}`;
}

// ===================== PRACTICE =====================
const INTENSITY={light:{n:"Light",d:"Shootaround and recovery. Fresh legs, less sharpness.",cond:-1,fat:-12,mult:.6,inj:0,max:1},
  normal:{n:"Normal",d:"A standard two-hour practice.",cond:1,fat:2,mult:1,inj:.006,max:2},
  hard:{n:"Hard",d:"Full-contact, up-and-down. Big gains, tired legs and some injury risk.",cond:3,fat:11,mult:1.4,inj:.03,max:3}};
const DRILLS={
  shoot:{n:"Shooting",i:"🎯",d:"Catch-and-shoot reps. Better from three next game."},
  finish:{n:"Finishing",i:"💪",d:"Layup lines through contact. Better at the rim."},
  defense:{n:"Shell defense",i:"🛡️",d:"Rotations and closeouts. Opponents shoot worse."},
  boards:{n:"Rebounding",i:"🧱",d:"Box-out wars. More offensive boards."},
  ball:{n:"Ball security",i:"🤲",d:"Press breaks and two-ball drills. Fewer turnovers."},
  ft:{n:"Free throws",i:"🎳",d:"Pressure free throws at the end of practice."},
  film:{n:"Film study",i:"🎬",d:"Scout the next opponent. A small edge on every trip."},
  cond:{n:"Conditioning",i:"🏃",d:"Suicides and sprints. Builds conditioning for late in games."},
  youth:{n:"Player development",i:"🌱",d:"Extra reps for freshmen and sophomores. They grow more this offseason."},
};
function prac(){if(!S.prac)S.prac={int:"normal",drills:["shoot","defense"],cond:55,fat:20,dev:0,log:[],done:null,pb:null};return S.prac}
function runPractice(){
  const P=prac(),k=talkKey();if(P.done===k)return;P.done=k;
  const I=INTENSITY[P.int],m=I.mult,dr=P.drills.slice(0,I.max),pb={three:0,rim:0,def:0,orb:0,to:0,ft:0,all:0};
  for(const d of dr){if(d==="shoot")pb.three+=.012*m;if(d==="finish")pb.rim+=.012*m;if(d==="defense")pb.def+=.008*m;if(d==="boards")pb.orb+=.025*m;if(d==="ball")pb.to+=.07*m;if(d==="ft")pb.ft+=.035*m;if(d==="film")pb.all+=.005*m;if(d==="cond")P.cond=clamp(P.cond+4*m,0,100);if(d==="youth")P.dev=Math.min(1.5,P.dev+.05*m)}
  P.cond=clamp(P.cond+I.cond,0,100);P.fat=clamp(P.fat+I.fat+6,0,100);
  pb.all-=Math.max(0,P.fat-50)*.0003;pb.late=(P.cond-50)*.00025;P.pb={k,...pb};
  let hurt=null;if(rnd()<I.inj){const c=myRotation().filter(p=>!p.inj&&!(p.star&&!(S.history||[]).length));if(c.length){hurt=pick(c);hurt.inj=1+Math.floor(rnd()*2)}}
  P.log.unshift({k:phaseDate(),txt:`${I.n} practice${dr.length?`: ${dr.map(x=>DRILLS[x].n).join(", ")}`:""}. Conditioning ${Math.round(P.cond)}, fatigue ${Math.round(P.fat)}.${hurt?` ${hurt.n} tweaked something and will miss ${hurt.inj} game${hurt.inj>1?"s":""}.`:""}`});
  if(P.log.length>10)P.log.pop();
  if(hurt)news(`Practice injury: ${hurt.pos} ${hurt.n} will miss ${hurt.inj} game${hurt.inj>1?"s":""}.`);
}
function pracBoost(id){const P=S.prac;return id===S.user&&P&&P.pb&&P.pb.k===talkKey()?P.pb:null}
function pracRest(){const P=prac();P.fat=clamp(P.fat-9,0,100)}
const meter=(l,v,c,sub)=>`<div class="pm"><div class="pm-top"><span>${l}</span><b style="color:${c}">${Math.round(v)}</b></div><div class="pm-bar"><i style="width:${v}%;background:${c}"></i></div><small>${sub}</small></div>`;
function tabPractice(){
  const P=prac(),I=INTENSITY[P.int],locked=P.done===talkKey();
  return `<div class="prac-head"><div><div class="eyebrow">Practice plan</div><h2>${esc(I.n)} · ${P.drills.slice(0,I.max).map(k=>DRILLS[k].n).join(", ")||"No drills"}</h2><p class="muted">Runs before your next game. Drill edges last that one game. ${locked?"Today's practice is done.":""}</p></div>
    <div class="pms">${meter("Conditioning",P.cond,"var(--good)","Helps late in games")}${meter("Fatigue",P.fat,P.fat>60?"var(--bad)":"var(--amber)",P.fat>50?"Tired legs cost you":"Fresh")}</div></div>
  <div class="panel"><h3>Intensity</h3><div class="ints">${Object.entries(INTENSITY).map(([k,x])=>`<button class="int ${P.int===k?"on":""}" data-act="pracInt" data-k="${k}" ${locked?"disabled":""}><b>${x.n}</b><small>${x.d}</small><em>Up to ${x.max} drill${x.max>1?"s":""} · fatigue ${x.fat>0?"+":""}${x.fat}</em></button>`).join("")}</div></div>
  <div class="panel"><h3>Drills · pick ${I.max}</h3><div class="drills">${Object.entries(DRILLS).map(([k,x])=>`<button class="drill ${P.drills.includes(k)?"on":""}" data-act="pracDrill" data-k="${k}" ${locked?"disabled":""}><span class="di" aria-hidden="true">${x.i}</span><b>${x.n}</b><small>${x.d}</small></button>`).join("")}</div>
    ${P.dev>0?`<p class="muted" style="font-size:13px">Banked development for your freshmen and sophomores: +${f1(P.dev)} rating this offseason.</p>`:""}</div>
  ${P.log.length?`<div class="panel"><h3>Practice log</h3><div class="plog">${P.log.map(l=>`<div><b class="num">${esc(l.k)}</b><p>${esc(l.txt)}</p></div>`).join("")}</div></div>`:""}`;
}

// ===================== UNIFORMS =====================
function uniDefaults(t){
  const light=c=>{const n=parseInt(c.slice(1),16),r=n>>16,g=n>>8&255,b=n&255;return r*.3+g*.59+b*.11>170};
  const alt=light(t.c2)?"#111418":t.c2;
  return [{k:"home",n:"Home",body:"#FFFFFF",trim:t.c1,num:t.c1},{k:"away",n:"Away",body:t.c1,trim:t.c2,num:t.c2},{k:"alt",n:"Alternate",body:alt,trim:t.c1,num:light(alt)?t.c1:"#FFFFFF"},{k:"throw",n:"Throwback",body:"#E9DFC6",trim:t.c1,num:t.c1}];
}
function uni(){const t=T(S.user);if(!S.uni||S.uni.team!==S.user)S.uni={team:S.user,sets:uniDefaults(t),edit:"home",pick:"auto",rec:{}};return S.uni}
function jerseySVG(x,abbr,w=120){
  return `<svg class="unisvg" viewBox="0 0 120 140" width="${w}" role="img" aria-label="${esc(x.n)} jersey">
    <path d="M30 6 Q38 4 44 6 Q48 26 60 26 Q72 26 76 6 Q82 4 90 6 L94 34 Q104 44 104 54 L104 134 Q104 138 100 138 L20 138 Q16 138 16 134 L16 54 Q16 44 26 34 Z" fill="${x.body}" stroke="${x.trim}" stroke-width="5" stroke-linejoin="round"/>
    <path d="M44 6 Q48 26 60 26 Q72 26 76 6" fill="none" stroke="${x.trim}" stroke-width="7"/>
    <text x="60" y="58" text-anchor="middle" font-family="Barlow Condensed, Arial Narrow, sans-serif" font-weight="700" font-size="15" fill="${x.num}" letter-spacing="1">${esc(abbr)}</text>
    <text x="60" y="110" text-anchor="middle" font-family="Graduate, Rockwell, serif" font-size="46" fill="${x.num}" stroke="${x.trim}" stroke-width="1.2">${T(S.user).roster.slice().sort((a,b)=>b.ovr-a.ovr)[0].no}</text></svg>`;
}
function uniForGame(gm){const U=uni(),home=gm.h===S.user;if(U.pick!=="auto")return U.pick;return home?"home":"away"}
function uniResult(gm){if(gm.h!==S.user&&gm.a!==S.user)return;const U=uni(),k=S.uniUse&&S.uniUse.k===talkKey()?S.uniUse.u:uniForGame(gm),R=U.rec[k]||(U.rec[k]={w:0,l:0});gm.winner===S.user?R.w++:R.l++}
function uniPicker(gm){
  const U=uni(),cur=uniForGame(gm);
  return `<div class="gd-uni"><span>Uniform</span>${[["auto","Auto"],...U.sets.map(x=>[x.k,x.n])].map(([k,n])=>{const x=U.sets.find(z=>z.k===k);return `<button class="uchip ${U.pick===k?"on":""}" data-act="uniPick" data-k="${k}">${x?`<i style="background:${x.body};border-color:${x.trim}"></i>`:""}${n}</button>`}).join("")}${U.pick==="auto"?`<span style="opacity:.75">· ${esc(U.sets.find(x=>x.k===cur).n)} today</span>`:""}</div>`;
}
const SWATCH=t=>[t.c1,t.c2,"#FFFFFF","#111418","#9AA3AE","#E9DFC6","#C9A227","#1F3A93"];
function tabUniforms(){
  const U=uni(),t=T(S.user),x=U.sets.find(z=>z.k===U.edit);
  const row=(p,l)=>`<div class="uni-row"><span>${l}</span><div class="sw">${SWATCH(t).map(c=>`<button class="swc ${x[p].toUpperCase()===c.toUpperCase()?"on":""}" style="background:${c}" data-act="uniColor" data-p="${p}" data-v="${c}" aria-label="${l} ${c}"></button>`).join("")}<input type="color" id="uc-${p}" value="${x[p].length===7?x[p]:"#ffffff"}" aria-label="Custom ${l.toLowerCase()} color"></div></div>`;
  return `<div class="panel" data-c="amber"><h3>Uniform sets</h3><div class="uni-sets">${U.sets.map(s=>{const r=U.rec[s.k];return `<button class="uni-set ${U.edit===s.k?"on":""}" data-act="uniEdit" data-k="${s.k}">${jerseySVG(s,t.abbr,70)}<b>${esc(s.n)}</b><small>${r?`${r.w}-${r.l} in these`:"Not worn yet"}</small></button>`}).join("")}</div></div>
  <div class="panel"><h3>Edit: ${esc(x.n)}</h3><div class="uni-edit"><div class="uni-big">${jerseySVG(x,t.abbr,180)}</div>
    <div class="uni-ctl">${row("body","Jersey")}${row("trim","Trim")}${row("num","Numbers")}<div class="row"><button class="small-btn" data-act="uniReset">Reset to school colors</button></div>
    <p class="muted" style="font-size:13px">Pick a uniform on each game card, or leave it on Auto (white at home, color on the road). Your record in each set is tracked.</p></div></div></div>`;
}

// ===================== BRACKET CHALLENGE =====================
const BC_PTS=[10,20,40,80,160,320];
function bcOpen(){const N=S.ncaa;return N&&N.round===1&&!N.games[1]&&N.champ==null}
function bc(){const N=S.ncaa;if(!N.bc)N.bc={picks:[[],[],[],[],[],[]],locked:false,view:1};return N.bc}
// Matchups for round r of your bracket, built from your own earlier picks.
function bcField(r){const N=S.ncaa,B=bc();if(r===1)return N.alive.slice();const prev=B.picks[r-2],f=bcField(r-1),out=[];for(let i=0;i*2<f.length;i++)out.push(prev[i]??null);return out}
function bcPick(r,i,id){const B=bc();if(B.locked)return;B.picks[r-1][i]=id;for(let rr=r;rr<6;rr++){const f=bcField(rr+1);B.picks[rr]=B.picks[rr].map((w,j)=>w!=null&&(f[j*2]===w||f[j*2+1]===w)?w:undefined)}}
function bcComplete(){const B=bc();return [1,2,3,4,5,6].every(r=>{const n=64>>r;for(let i=0;i<n;i++)if(B.picks[r-1][i]==null)return false;return true})}
function bcFillChalk(){const N=S.ncaa,B=bc();for(let r=1;r<=6;r++){const f=bcField(r);for(let i=0;i*2<f.length;i++)if(B.picks[r-1][i]==null){const a=f[i*2],b=f[i*2+1];B.picks[r-1][i]=N.seed[a]<N.seed[b]||(N.seed[a]===N.seed[b]&&netOf(a)<netOf(b))?a:b}}}
function bcLock(){const B=bc();if(B.locked)return;if(!bcComplete())bcFillChalk();B.locked=true;B.chalk=chalkBracket()}
function chalkBracket(){const N=S.ncaa,p=[];let f=N.alive.slice();for(let r=1;r<=6;r++){const w=[];for(let i=0;i*2<f.length;i++){const a=f[i*2],b=f[i*2+1];w.push(N.seed[a]<=N.seed[b]?a:b)}p.push(w);f=w}return p}
function bcScore(picks){const N=S.ncaa;let s=0,max=0;const alive=new Set(N.champ!=null?[N.champ]:N.alive);
  for(let r=1;r<=6;r++){const gs=N.games[r];(picks[r-1]||[]).forEach((w,i)=>{if(gs&&gs[i]){if(gs[i].winner===w){s+=BC_PTS[r-1];max+=BC_PTS[r-1]}}else if(alive.has(w))max+=BC_PTS[r-1]})}
  return {s,max};
}
function fanPercentile(){
  const N=S.ncaa,B=bc();if(N.champ==null||!B.locked)return null;if(B.pctl!=null)return B.pctl;const mine=bcScore(B.picks).s;let beat=0,n=400;
  for(let k=0;k<n;k++){let f=N.alive0.slice();const p=[];for(let r=1;r<=6;r++){const w=[];for(let i=0;i*2<f.length;i++){const a=f[i*2],b=f[i*2+1],pa=1/(1+Math.exp(-(N.seed[b]-N.seed[a])*.22));w.push(rnd()<pa?a:b)}p.push(w);f=w}if(bcScore(p).s<mine)beat++}
  return B.pctl=Math.round(beat/n*100);
}
function bcPanel(){
  const N=S.ncaa;if(!N||(!bcOpen()&&!(N.bc&&N.bc.locked)))return "";
  const B=bc();
  if(B.locked){const sc=bcScore(B.picks),ch=bcScore(B.chalk||chalkBracket()),champPick=B.picks[5][0],p=fanPercentile();
    return `<div class="panel" data-c="amber"><div class="row" style="justify-content:space-between"><h3>Your bracket</h3><span class="tag amber">${sc.s} pts</span></div>
      <div class="statgrid"><div><span class="big">${sc.s}</span><span>Points</span></div><div><span class="big">${sc.max}</span><span>Max possible</span></div><div><span class="big">${ch.s}</span><span>Chalk bracket</span></div><div><span class="big">${champPick!=null?esc(T(champPick).abbr):"—"}</span><span>Your champion pick</span></div>${p!=null?`<div><span class="big">${p}%</span><span>Of fan brackets beaten</span></div>`:""}</div>
      <p class="muted" style="font-size:13px">Scoring: ${BC_PTS.join(", ")} points per correct pick, first round through the title game.</p></div>`}
  const r=B.view||1,f=bcField(r),games=[];for(let i=0;i*2<f.length;i++)games.push([f[i*2],f[i*2+1],i]);
  const done=r=>{const n=64>>r;for(let i=0;i<n;i++)if(B.picks[r-1][i]==null)return false;return true};
  return `<div class="panel" data-c="amber"><div class="row" style="justify-content:space-between"><h3>Bracket challenge</h3><span class="tag amber">Locks at tip-off</span></div>
    <p>Pick every game before the first round tips off. ${BC_PTS.join(", ")} points per correct pick by round.</p>
    <div class="aggr">${[1,2,3,4,5,6].map(k=>`<button class="tab ${k===r?"on":""}" data-act="bcView" data-r="${k}" ${k>1&&!done(k-1)?"disabled":""}>${NCAA_ROUNDS[k]}${done(k)?" ✓":""}</button>`).join("")}</div>
    <div class="bcg">${games.map(([a,b,i])=>{const w=B.picks[r-1][i];const btn=id=>id==null?`<span class="sub">Pick earlier round</span>`:`<button class="bcp ${w===id?"on":""} ${id===S.user?"mine":""}" data-act="bcPick" data-r="${r}" data-i="${i}" data-id="${id}"><span class="seed">${N.seed[id]}</span>${esc(T(id).name)}</button>`;
      return `<div class="bcm">${r<=4?`<span class="sub">${REGIONS[Math.floor(i/(8>>(r-1)))]}</span>`:""}${btn(a)}${btn(b)}</div>`}).join("")}</div>
    <div class="row"><button class="small-btn" data-act="bcChalk">Fill the rest with higher seeds</button><button class="small-btn" data-act="bcReset">Start over</button>${bcComplete()?'<span class="tag good">Bracket complete</span>':""}</div></div>`;
}

// ===================== CINDERELLAS, SENIOR NIGHT, SHOT OF THE YEAR =====================
function cinderellaCheck(games,r){
  const N=S.ncaa;N.cind=N.cind||[];
  for(const g of games){const w=g.winner,s=N.seed[w];if(r>=2&&s>=10&&!N.cind.includes(w)){N.cind.push(w);wire("Cinderella",`No. ${s} seed ${T(w).name} are dancing into the ${NCAA_ROUNDS[r+1]||"next round"}!`)}
    if(w===S.user&&s>=11&&r>=1)unlock("cinderella")}
}
function noteBuzzer(gm,b){
  S.bzz=S.bzz||[];const imp=gm.type==="ncaa"?3:gm.type==="ct"?2:1;S.bzz.push({...b,label:gm.label,imp,season:S.season});
  wire("Buzzer-beater",`${PL[b.pid]?PL[b.pid].n:"A hero"} beats the buzzer as ${T(b.tid).name} top ${T(b.opp).name} (${gm.label}).`,b.pid);
  if(b.tid===S.user)unlock("buzzer");
}
function shotOfYear(){const L=(S.bzz||[]).filter(b=>b.season===S.season);return L.sort((a,b)=>b.imp-a.imp||(b.tid===S.user)-(a.tid===S.user))[0]||null}

// ===================== ACHIEVEMENTS =====================
const ACH={
  firstw:["🏀","First win","Win your first game","bronze"],ranked:["🎯","Giant killer","Beat a ranked team","bronze"],no1:["👑","Toppled the king","Beat the No. 1 team","gold"],
  streak10:["🔥","Heater","Win 10 games in a row","silver"],w20:["✌️","Twenty-win season","Win 20 games in a season","bronze"],w30:["🌟","Thirty-win season","Win 30 games in a season","gold"],
  regchamp:["🏆","Regular-season champs","Win your conference regular season","silver"],ctchamp:["✂️","Cut down the nets","Win your conference tournament","silver"],
  dance:["🎟️","Going dancing","Make the NCAA Tournament","bronze"],s16:["🍬","Sweet 16","Reach the Sweet 16","silver"],f4:["🏟️","Final Four","Reach the Final Four","gold"],
  title:["💍","National champions","Win the national title","gold"],b2b:["🔁","Back-to-back","Win two titles in a row","gold"],cinderella:["👠","Cinderella","Win an NCAA game as a 11 seed or worse","silver"],
  poy:["🏅","Player of the Year","Coach the National Player of the Year","gold"],century:["💯","Century mark","Score 100 points in a game","silver"],buzzer:["⏱️","At the buzzer","Win on a buzzer-beater","silver"],
  senior:["🎓","Senior Night","Win on Senior Night","bronze"],topclass:["✍️","Top recruiting class","Sign the No. 1 class","gold"],newjob:["🧳","New address","Take a new job","bronze"],
  bracket:["📝","Bracket genius","Score 800+ in the bracket challenge","gold"],unbeatenconf:["🧹","Clean sweep","Go unbeaten in conference play","gold"],
};
const TIER_C={bronze:"#cd8a4f",silver:"#c7d0dc",gold:"#ffd34d"};
function unlock(k){S.ach=S.ach||{};if(S.ach[k])return;S.ach[k]={season:S.season};S.toasts=(S.toasts||[]).concat(k)}
function showToasts(){
  const q=S&&S.toasts;if(!q||!q.length)return;S.toasts=[];const box=document.getElementById("toasts");if(!box)return;
  q.forEach((k,i)=>{const a=ACH[k];if(!a)return;const el=document.createElement("div");el.className="toast";el.style.setProperty("--tc",TIER_C[a[3]]);el.style.animationDelay=`${i*.25}s,${4+i*.25}s`;
    el.innerHTML=`<span class="ti">${a[0]}</span><div><small>Achievement unlocked</small><b>${esc(a[1])}</b></div>`;box.appendChild(el);setTimeout(()=>el.remove(),5200+i*250)});
}
function gameAch(gm){
  const u=S.user;if(gm.h!==u&&gm.a!==u)return;const won=gm.winner===u,o=gm.h===u?gm.a:gm.h,my=gm.h===u?gm.hs:gm.as;
  if(my>=100)unlock("century");if(!won)return;unlock("firstw");
  const r=rankOf(o);if(r<=25)unlock("ranked");if(r===1)unlock("no1");if(isSeniorNight(gm))unlock("senior");
  let st=0;for(let i=S.results.length-1;i>=0;i--){const g=S.results[i];if(g.h!==u&&g.a!==u)continue;if((g.h===u)===(g.hs>g.as))st++;else break}if(st>=10)unlock("streak10");
  const w=record(u).w;if(w>=20)unlock("w20");if(w>=30)unlock("w30");
}
function seasonAch(){
  const u=S.user,N=S.ncaa,h=S.history.at(-1);
  if(h.regChamp)unlock("regchamp");if(h.confChamp)unlock("ctchamp");if(N.seed[u]!=null)unlock("dance");const w=ncaaWins(u);if(w>=2)unlock("s16");if(w>=4)unlock("f4");
  if(N.champ===u){unlock("title");const p=S.history.at(-2);if(p&&p.champ===p.team&&p.season===S.season-1)unlock("b2b")}
  if(S.poy&&S.poy[0]&&S.poy[0].team===u)unlock("poy");if(h.cl===0&&h.cw>0)unlock("unbeatenconf");
  if(N.bc&&N.bc.locked&&bcScore(N.bc.picks).s>=800)unlock("bracket");
}

// ===================== YEARBOOK & TROPHY ROOM =====================
function buildYearbook(){
  const u=S.user,t=T(u),h=S.history.at(-1),N=S.ncaa;
  const games=S.results.filter(g=>g.h===u||g.a===u).map(g=>{const o=g.h===u?g.a:g.h,ms=g.h===u?g.hs:g.as,ts=g.h===u?g.as:g.hs;return {a:T(o).abbr,w:ms>ts,sc:`${ms}-${ts}`,tag:g.type==="ncaa"?"NCAA":g.type==="ct"?"CT":g.neutral?"N":g.h===u?"":"@"}});
  const ps=t.roster.filter(p=>p.s.g>0);const by=k=>ps.slice().sort((a,b)=>k(b)-k(a))[0];
  const mvp=ps.map(p=>({p,v:poyScore(p,u)})).sort((a,b)=>b.v-a.v)[0];
  const pg=(p,k)=>p.s[k]/Math.max(1,p.s.g);
  const lead=[["Points",by(p=>pg(p,"pts")),p=>f1(pg(p,"pts"))+" ppg"],["Rebounds",by(p=>(p.s.orb+p.s.drb)/p.s.g),p=>f1((p.s.orb+p.s.drb)/p.s.g)+" rpg"],["Assists",by(p=>pg(p,"ast")),p=>f1(pg(p,"ast"))+" apg"],["Threes",by(p=>p.s.tpm),p=>p.s.tpm+" made"]]
    .filter(x=>x[1]).map(([l,p,f])=>({l,n:p.n,pid:p.id,v:f(p)}));
  const aw=[];for(const p of t.roster)for(const a of p.aw||[])if(a.startsWith(String(S.season)))aw.push({n:p.n,a:a.slice(5)});
  const seniors=seniorsOf(t).map(p=>({n:p.n,pos:p.pos,line:statLine(p)}));
  const ex=expWins(u),diff=h.w-ex,tw=ncaaWins(u);
  const score=diff*1.2+(h.seed?3:-2)+tw*2.5+(N.champ===u?6:0)+(h.confChamp?1.5:0);
  const grade=score>=12?"A+":score>=8?"A":score>=5?"B+":score>=2?"B":score>=-1?"C":score>=-4?"D":"F";
  const sh=shotOfYear();
  return {season:S.season,team:u,w:h.w,l:h.l,cw:h.cw,cl:h.cl,result:h.result,grade,games,mvp:mvp?{n:mvp.p.n,pid:mvp.p.id,pos:mvp.p.pos,no:mvp.p.no,line:statLine(mvp.p)}:null,lead,aw,seniors,
    shot:sh&&sh.tid===u?{n:PL[sh.pid]?PL[sh.pid].n:"",label:sh.label,opp:T(sh.opp).abbr}:null,exp:Math.round(ex),lede:ybLede(h,ex,tw)};
}
function ybLede(h,ex,tw){
  const t=T(h.team),N=S.ncaa;
  if(N.champ===h.team)return `They'll hang this banner forever. ${t.name} went ${h.w}-${h.l} and cut down the nets in ${N.site}.`;
  if(tw>=4)return `A Final Four season. ${t.name} won ${h.w} games and made it to the last weekend of college basketball.`;
  if(h.seed&&tw>=2)return `${t.name} danced into the second weekend as a No. ${h.seed} seed and finished ${h.w}-${h.l}.`;
  if(h.seed)return `${t.name} went ${h.w}-${h.l} and heard their name on Selection Sunday as a No. ${h.seed} seed.`;
  if(h.w>=ex+3)return `Nobody saw this coming. Picked for about ${Math.round(ex)} wins, ${t.name} won ${h.w}, even without a bid.`;
  return `A ${h.w}-${h.l} season at ${t.arena}. Not the March anyone wanted, but the work for next year starts now.`;
}
function ybHTML(y){
  const t=T(y.team);
  return `<div class="yb" style="--c1:${t.c1}"><div class="yb-cover"><div class="yb-mast">${seasonLabel(y.season)} Yearbook</div>
    <div class="yb-team">${logo(t)}<div><b>${esc(t.name)}</b><span>${esc(y.result)}</span></div></div>
    <div class="yb-rec"><b>${y.w}-${y.l}</b><span>${y.cw}-${y.cl} in conference</span></div><div class="yb-grade"><small>Grade</small>${y.grade}</div></div>
  <div class="yb-page"><p class="yb-lede">${esc(y.lede)}</p>
    <h3 class="yb-h">The season, game by game</h3><div class="ybgames">${y.games.map(g=>`<div class="ybg ${g.w?"w":"l"}"><span>${esc(g.tag)}</span><b>${esc(g.a)}</b><small>${g.w?"W":"L"} ${g.sc}</small></div>`).join("")}</div>
    ${y.mvp?`<h3 class="yb-h">Team MVP</h3><div class="ybmvp"><span class="ybno">#${y.mvp.no}</span><div><b>${esc(y.mvp.n)}</b><span>${POS_NAME[y.mvp.pos]}</span><small>${esc(y.mvp.line)}</small></div></div>`:""}
    <h3 class="yb-h">Team leaders</h3><div class="ybl">${y.lead.map(l=>`<div><span>${esc(l.l)}</span><b>${esc(l.v)}</b><small>${esc(l.n)}</small></div>`).join("")}</div>
    ${y.shot?`<h3 class="yb-h">Shot of the year</h3><div class="ybaw"><div>${esc(y.shot.n)} at the buzzer vs ${esc(y.shot.opp)} <span>· ${esc(y.shot.label)}</span></div></div>`:""}
    ${y.aw.length?`<h3 class="yb-h">Honors</h3><div class="ybaw">${y.aw.map(a=>`<div>${esc(a.n)} <span>· ${esc(a.a)}</span></div>`).join("")}</div>`:""}
    ${y.seniors.length?`<h3 class="yb-h">Senior Night: the class of ${y.season}</h3><div class="ybsen">${y.seniors.map(s=>`<div><b>${esc(s.n)}</b><small>${s.pos} · ${esc(s.line)}</small></div>`).join("")}</div>`:""}
    <p class="yb-sign">Picked for about ${y.exp} wins. Won ${y.w}.</p></div></div>`;
}
function renderYearbook(){const y=(S.yearbooks||[])[S.ybView];if(!y){S.ybView=null;return renderCore()}app.innerHTML=`${ybHTML(y)}<div class="row"><button class="btn ghost" data-act="ybClose">← Back to the trophy room</button></div>`}
function tabTrophies(){
  const H=(S.history||[]),cases=[];
  for(const h of H){const t=T(h.team),r=h.result||"";
    if(h.champ===h.team)cases.push({i:"🏆",n:"National Champions",y:h.season,t,nat:true});
    else if(/Final Four|National Championship/.test(r))cases.push({i:"🏟️",n:"Final Four",y:h.season,t});
    else if(/Elite Eight/.test(r))cases.push({i:"🥉",n:"Elite Eight",y:h.season,t});
    else if(/Sweet 16/.test(r))cases.push({i:"🍬",n:"Sweet 16",y:h.season,t});
    if(h.confChamp)cases.push({i:"✂️",n:`${CONFS[t.conf]} Tournament champs`,y:h.season,t});
    if(h.regChamp)cases.push({i:"🏅",n:"Regular-season champs",y:h.season,t});
    if(h.poy&&h.poy.team===h.team)cases.push({i:"🏀",n:`POY: ${h.poy.name}`,y:h.season,t});
  }
  const bids=H.filter(h=>h.seed).length,ach=S.ach||{},n=Object.keys(ach).length;
  const books=(S.yearbooks||[]).map((y,i)=>({y,i}));
  return `<div class="troom"><div class="tr-head"><div class="eyebrow">Trophy room</div><h2>${esc(T(S.user).name)}</h2>
    <div class="tr-stats"><div><b>${H.filter(h=>h.champ===h.team).length}</b><span>National titles</span></div><div><b>${H.filter(h=>/Final Four|National/.test(h.result||"")||h.champ===h.team).length}</b><span>Final Fours</span></div><div><b>${bids}</b><span>NCAA bids</span></div><div><b>${H.filter(h=>h.confChamp).length+H.filter(h=>h.regChamp).length}</b><span>Conference titles</span></div></div></div>
    ${cases.length?`<div class="shelf">${cases.slice().reverse().map(c=>`<div class="case ${c.nat?"nat":""}" style="--c1:${c.t.c1}"><span class="ci" aria-hidden="true">${c.i}</span><b>${esc(c.n)}</b><small>${seasonLabel(c.y)} · ${esc(c.t.abbr)}</small></div>`).join("")}</div>`:'<p class="muted" style="text-align:center">Empty shelves. Win something and it goes here.</p>'}</div>
  <div class="panel"><h3>Yearbooks</h3>${books.length?`<div class="books">${books.slice().reverse().map(({y,i})=>`<button class="book" style="--c1:${T(y.team).c1}" data-act="ybOpen" data-s="${i}"><span>${String(y.season).slice(2)}</span><b>${esc(T(y.team).abbr)}</b><i>${y.grade}</i><small>${y.w}-${y.l}</small></button>`).join("")}</div>`:'<p class="muted">Finish a season to get your first yearbook.</p>'}</div>
  ${(S.bzz||[]).some(b=>b.tid===S.user)?`<div class="panel"><h3>Buzzer-beaters</h3><div class="news">${S.bzz.filter(b=>b.tid===S.user).slice(-8).reverse().map(b=>`<div>${esc(PL[b.pid]?PL[b.pid].n:"Former player")} vs ${esc(T(b.opp).name)} · ${esc(b.label)} · ${seasonLabel(b.season)}</div>`).join("")}</div></div>`:""}
  <div class="panel" data-c="amber"><div class="row" style="justify-content:space-between"><h3>Achievements</h3><span class="tag amber">${n} of ${Object.keys(ACH).length}</span></div>
    <div class="achs">${Object.entries(ACH).map(([k,[i,nm,d,tier]])=>`<div class="ach ${ach[k]?"on":""}" style="--tc:${TIER_C[tier]}"><span class="ai" aria-hidden="true">${i}</span><div><em>${tier}</em><b>${esc(nm)}</b><small>${esc(d)}${ach[k]?` · ${seasonLabel(ach[k].season)}`:""}</small></div></div>`).join("")}</div></div>`;
}

// ===================== MOMENTUM, CROWD & HOT HANDS =====================
// g.mom runs from -1 (road team rolling) to +1 (home team rolling). Runs build it, every trip bleeds a little off.
function momShift(g,id,pts){g.mom=clamp((g.mom||0)+(id===g.home?1:-1)*pts*.05*(g.ssT&&g.ssT.includes("silent")?1.3:1)*(S&&(g.home===S.user||g.away===S.user)&&isDem("rock")?1.3:1),-1,1)}
function crowdLevel(g){
  if(g.neutral)return {n:g.type==="ncaa"?"Tournament crowd":"Neutral floor",v:.4};
  const v=clamp((T(g.home).hfa/5)*.7+(g.mom||0)*.3+(g.gd?.12:0),0,1);
  return {n:v>=.85?"Deafening":v>=.65?"Rocking":v>=.45?"Into it":v>=.25?"Restless":"Quiet",v};
}
// Hot and cold hands: three straight makes heats a shooter up, five straight misses turns him cold.
function hcMod(g,p){const s=(g.hc&&g.hc[p.id])||0;return s>=3?.025:s<=-5?-.02:0}
function hcUpdate(g,p,made){
  g.hc=g.hc||{};const s=g.hc[p.id]||0,n=made?Math.max(0,s)+1:Math.min(0,s)-1;g.hc[p.id]=n;
  if(n===3)return ` ${p.n} is HEATING UP.`;if(n===-5)return ` ${p.n} has gone ice cold.`;return "";
}
const hcIcon=(g,p)=>{const s=(g.hc&&g.hc[p.id])||0;return s>=3?"🔥":s<=-5?"🧊":""};

// ===================== COLLEGE GAMEDAY =====================
// One marquee game each week gets the show: a guest picker, a packed student section and a bigger crowd edge.
const GD_DAYS=[6,12,15,18,21,24,27,30];
const GUESTS=["a Hall of Fame point guard","a two-time national champion coach","the school's most famous alum","a chart-topping country singer","a Super Bowl MVP","an Olympic gold medalist","a late-night talk show host","the student section's pick of the week"];
function gamedayFor(day){
  if(S.phase!=="regular"||!GD_DAYS.includes(day))return null;
  S.gd=S.gd||{};const k=S.season+":"+day;if(S.gd[k])return S.gd[k];
  const games=S.schedule[day].map(([h,a,ev])=>({h,a,ev}));if(!games.length)return null;
  const r=id=>Math.min(50,rankOf(id));
  const best=games.map(g=>({g,v:(50-r(g.h))+(50-r(g.a))-Math.abs(r(g.h)-r(g.a))*.3+(rivalryOf(g.h,g.a)?12:0)+(T(g.h).hfa*2)})).sort((x,y)=>y.v-x.v)[0].g;
  const p=winProb(best.h,best.a,best.ev>0),pickH=rnd()<clamp(p+.08,.15,.9);
  return S.gd[k]={day,h:best.h,a:best.a,ev:best.ev,guest:pick(GUESTS),pick:pickH?best.h:best.a};
}
const isGameDay=gm=>{const G=gamedayFor(S.day);return !!G&&gm&&gm.h===G.h&&gm.a===G.a};
function gamedayCard(){
  const G=gamedayFor(S.day);if(!G)return "";const h=T(G.h),a=T(G.a),mine=G.h===S.user||G.a===S.user;
  return `<div class="panel gdshow" style="--th:${h.c1};--ta:${a.c1}"><div class="row" style="justify-content:space-between"><h3>College GameDay</h3><span class="tag amber">Live from ${esc(G.ev?EVENTS[G.ev-1]:h.arena)}</span></div>
    <div class="row" style="justify-content:space-between;flex-wrap:nowrap"><span class="row" style="gap:8px;flex-wrap:nowrap">${badge(a)}<b>${rankTag(a.id)}${esc(a.name)}</b></span><span class="muted">${G.ev?"vs":"at"}</span><span class="row" style="gap:8px;flex-wrap:nowrap;justify-content:flex-end"><b>${rankTag(h.id)}${esc(h.name)}</b>${badge(h)}</span></div>
    <p>Guest picker, ${esc(G.guest)}, puts on the ${esc(T(G.pick).name)} headgear.${mine?` The whole country is watching ${esc(T(S.user).name)}.`:""}</p>
    <p class="muted" style="font-size:13px">${G.ev?"A neutral floor, but the place is packed.":`The students camped out overnight. ${esc(h.abbr)} get an extra crowd boost.`}</p></div>`;
}
function gamedayResult(gm){
  const G=gamedayFor(S.day);if(!G||gm.h!==G.h||gm.a!==G.a)return;
  const ok=gm.winner===G.pick;wire("GameDay",`${T(gm.winner).name} win the College GameDay game, ${Math.max(gm.hs,gm.as)}-${Math.min(gm.hs,gm.as)}. The guest picker ${ok?"called it":"whiffed"}.`);
}

// ===================== RIVALRY WEEK & TRASH TALK =====================
const isRivalryWeek=()=>S.phase==="regular"&&S.day>=DAYS-3;
function seriesOf(a,b){S.series=S.series||{};return S.series[pairKey(a,b)]||(S.series[pairKey(a,b)]={[a]:0,[b]:0,last:null})}
function seriesNote(gm){if(!rivalryOf(gm.h,gm.a))return;const s=seriesOf(gm.h,gm.a);s[gm.winner]=(s[gm.winner]||0)+1;s.last={season:S.season,w:gm.winner,hs:gm.hs,as:gm.as,h:gm.h,a:gm.a}}
const TRASH=[(p,t)=>`"We're not scared of ${t}. We'll see them on our floor."`,(p,t)=>`"${t} talk a lot for a team that can't guard anybody."`,(p,t)=>`"I've had this game circled since the schedule came out."`,(p,t)=>`"Their fans better bring earplugs. It's going to get loud."`,(p,t)=>`"Honestly? I don't think they're that good."`];
function trashFor(gm){
  S.trash=S.trash||{};const k=gameKey(gm)+":"+S.season;if(S.trash[k])return S.trash[k];
  const u=S.user,o=gm.h===u?gm.a:gm.h,op=T(o).roster.slice().sort((a,b)=>b.ovr-a.ovr)[0];
  return S.trash[k]={k,pid:op.id,q:pick(TRASH)(op,T(u).name),choice:null};
}
function trashEdge(gm,id){
  if(!S.trash||!rivalryOf(gm.h,gm.a)||(gm.h!==S.user&&gm.a!==S.user))return 0;const X=S.trash[gameKey(gm)+":"+S.season];if(!X||!X.choice)return 0;
  if(X.choice==="wall")return id===S.user?.005:0;if(X.choice==="fire")return id===S.user?.002:.004;return 0;
}
function rivalryCard(gm){
  const riv=rivalryOf(gm.h,gm.a);if(!riv||(gm.h!==S.user&&gm.a!==S.user))return "";
  const u=S.user,o=gm.h===u?gm.a:gm.h,s=seriesOf(u,o),X=trashFor(gm),op=PL[X.pid],L=s.last;
  return `<div class="panel event rivc" style="--c1:${T(o).c1}"><div class="row" style="justify-content:space-between"><h3>${isRivalryWeek()?"Rivalry Week":"Rivalry game"}: ${esc(riv)}</h3><span class="tag amber">Series ${s[u]||0}-${s[o]||0}</span></div>
    <p class="muted" style="font-size:13.5px">Your record against ${esc(T(o).name)} in this dynasty.${L?` Last meeting: ${esc(T(L.w).name)} won ${Math.max(L.hs,L.as)}-${Math.min(L.hs,L.as)} (${seasonLabel(L.season)}).`:" This is the first meeting."}</p>
    ${op?`<blockquote class="trash"><p>${esc(X.q)}</p><cite>${esc(op.n)}, ${esc(T(o).abbr)} ${op.pos}</cite></blockquote>`:""}
    ${X.choice?`<p><span class="tag good">${X.choice==="wall"?"Posted on the locker room wall":X.choice==="fire"?"Your guys fired back":"No comment"}</span> ${X.choice==="wall"?"Your team plays with an edge tonight.":X.choice==="fire"?"Your locker room loved it, but you just fired up their side too.":"You kept it boring. No edge either way."}</p>`
      :`<div class="row"><button class="small-btn" data-act="trash" data-c="wall">Post it on the locker room wall</button><button class="small-btn" data-act="trash" data-c="fire">Fire back on social media</button><button class="small-btn" data-act="trash" data-c="none">No comment</button></div>`}</div>`;
}
function trashChoose(c){const gm=userGame();if(!gm||!rivalryOf(gm.h,gm.a))return;const X=trashFor(gm);if(X.choice)return;X.choice=c;
  if(c==="fire"){for(const p of T(S.user).roster){relInit(p);if(p.per==="hothead"||p.per==="diva")relAdj(p,4);else relAdj(p,1)}relLog("Your team fired back at their rival on social media. The locker room loved it.")}}

// ===================== THIS WEEK IN HOOPS & WEEKLY AWARDS =====================
function weekAcc(){if(!S.wk||S.wk.season!==S.season)S.wk={season:S.season,stars:[],upsets:[],net0:{...rankData().netRank},games:[]};return S.wk}
function weekNote(games){
  const W=weekAcc(),L=roundLog();
  for(const s of L.stars)W.stars.push({pid:s.pid,tid:s.tid,v:s.v,line:s.line,opp:s.opp,won:s.won});
  for(const gm of games){const w=gm.winner,l=w===gm.h?gm.a:gm.h,rl=rankOf(l),rw=rankOf(w);if(rl<=25&&(rw>rl+8))W.upsets.push({w,l,rw,rl,sc:`${Math.max(gm.hs,gm.as)}-${Math.min(gm.hs,gm.as)}`,lab:gm.label});
    if(gm.h===S.user||gm.a===S.user)W.games.push({o:gm.h===S.user?gm.a:gm.h,won:gm.winner===S.user,sc:`${gm.h===S.user?gm.hs:gm.as}-${gm.h===S.user?gm.as:gm.hs}`})}
}
// Best player across the week: summed game scores, so a two-game week counts double.
function weekBest(list,filter){const by={};for(const s of list){if(filter&&!filter(s))continue;const b=by[s.pid]||(by[s.pid]={pid:s.pid,tid:s.tid,v:0,lines:[]});b.v+=s.v;b.lines.push(`${s.line} vs ${T(s.opp).abbr}`)}return Object.values(by).sort((a,b)=>b.v-a.v)[0]||null}
function buildWeekly(){
  const W=weekAcc();if(!W.stars.length)return;
  const RD=rankData(),A=S.ap||{prev:{},rank:{}},week=S.apWeek||1,dt=phaseDate();
  const potw=weekBest(W.stars),fotw=weekBest(W.stars,s=>PL[s.pid]&&PL[s.pid].yr===0);
  const confPotw=CONFS.map((c,ci)=>({ci,b:weekBest(W.stars,s=>T(s.tid).conf===ci)})).filter(x=>x.b);
  const lab=`Week ${week}`;
  if(potw){award(potw.pid,`${S.season} National Player of the Week (${lab})`);S.potw=(S.potw||[]).concat({season:S.season,week,pid:potw.pid,tid:potw.tid}).slice(-60);if(potw.tid===S.user)news(`${PL[potw.pid].n} is the National Player of the Week!`)}
  if(fotw)award(fotw.pid,`${S.season} National Freshman of the Week (${lab})`);
  const mc=confPotw.find(x=>x.ci===T(S.user).conf);if(mc&&mc.b.tid===S.user&&(!potw||potw.pid!==mc.b.pid)){award(mc.b.pid,`${S.season} ${CONFS[mc.ci]} Player of the Week (${lab})`);news(`${PL[mc.b.pid].n} is the ${CONFS[mc.ci]} Player of the Week.`)}
  const movers=rankIds().slice(0,25).map(id=>({id,now:A.rank[id],was:A.prev[id]||99})).map(x=>({...x,d:(x.was>25?26:x.was)-x.now}));
  const up=movers.filter(x=>x.d>0).sort((a,b)=>b.d-a.d).slice(0,3),dn=rankIds().slice(0,60).map(id=>({id,now:A.rank[id],was:A.prev[id]||99})).filter(x=>x.was<=25&&x.now>x.was).map(x=>({...x,d:x.now-x.was})).sort((a,b)=>b.d-a.d).slice(0,3);
  const F=projectField(S.phase!=="regular");
  const bub=S.teams.map(t=>t.id).filter(id=>RD.netRank[id]>=28&&RD.netRank[id]<=62).map(id=>({id,d:(W.net0[id]||RD.netRank[id])-RD.netRank[id]}));
  const bw=bub.filter(x=>x.d>0).sort((a,b)=>b.d-a.d).slice(0,4),bl=bub.filter(x=>x.d<0).sort((a,b)=>a.d-b.d).slice(0,4);
  const up1=W.upsets.sort((a,b)=>(b.rw-b.rl)-(a.rw-a.rl))[0];
  S.weekly={season:S.season,week,dt,potw,fotw,conf:confPotw.map(x=>({ci:x.ci,pid:x.b.pid,tid:x.b.tid,line:x.b.lines[0]})),up,dn,bw,bl,lastIn:F.lastIn,firstOut:F.firstOut,upset:up1||null,upsets:W.upsets.slice(0,5),mine:W.games,myNet:[W.net0[S.user],RD.netRank[S.user]]};
  S.wk=null;
}
function tabWeekly(){
  const W=S.weekly;if(!W)return '<div class="panel"><p class="muted">The first issue comes out after week one.</p></div>';
  const pn=pid=>PL[pid]?plink(pid,PL[pid].n):"Former player",tn=id=>esc(T(id).name);
  const pc=(k,b)=>b?`<div class="aac ${b.tid===S.user?"me":""}" style="--c1:${T(b.tid).c1}"><span class="ap">${k}</span><b>${pn(b.pid)}</b><span class="sub">${tn(b.tid)} · ${esc(b.lines?b.lines.join("; "):b.line)}</span></div>`:"";
  return `<div class="weekly-mast"><h2>This Week in Hoops</h2><span class="eyebrow">Week ${W.week} · ${esc(W.dt)}</span></div>
  ${W.upset?`<div class="upset" style="background:linear-gradient(135deg,${T(W.upset.w).c1},color-mix(in srgb,${T(W.upset.w).c1} 35%,#000));color:#fff"><span class="upset-k">Upset of the week</span><span class="upset-h">${tn(W.upset.w)} ${W.upset.rw<=25?`(No. ${W.upset.rw})`:""} take down No. ${W.upset.rl} ${tn(W.upset.l)}</span><span class="upset-s">${esc(W.upset.sc)} · ${esc(W.upset.lab)}</span></div>`:""}
  <div class="aa">${pc("National Player of the Week",W.potw)}${pc("Freshman of the Week",W.fotw)}</div>
  <div class="grid2">
    <div class="panel"><h3>Poll movers</h3><div class="tw"><table class="tbl"><tbody>${W.up.map(x=>`<tr class="${x.id===S.user?"me":""}"><td>${teamCell(x.id)}</td><td class="n"><span class="mv up">▲${x.d}</span></td></tr>`).join("")}${W.dn.map(x=>`<tr class="${x.id===S.user?"me":""}"><td>${teamCell(x.id)}</td><td class="n"><span class="mv dn">▼${x.d}</span></td></tr>`).join("")}</tbody></table></div></div>
    <div class="panel"><h3>Bubble watch</h3><p><b class="sec-good">Helped themselves:</b> ${W.bw.map(x=>`${tn(x.id)} (+${x.d})`).join(", ")||"nobody"}</p><p><b class="sec-bad">Hurt themselves:</b> ${W.bl.map(x=>`${tn(x.id)} (${x.d})`).join(", ")||"nobody"}</p>
      <p class="muted" style="font-size:13.5px">Last four in: ${W.lastIn.map(tn).join(", ")}. First four out: ${W.firstOut.map(tn).join(", ")}.</p></div>
  </div>
  <div class="panel"><h3>Conference Players of the Week</h3><div class="tw"><table class="tbl"><tbody>${W.conf.map(x=>`<tr class="${x.tid===S.user?"me":""}"><td class="sub">${esc(CONFS[x.ci])}</td><td>${pn(x.pid)} <span class="sub">${esc(T(x.tid).abbr)}</span></td><td class="sub hm">${esc(x.line)}</td></tr>`).join("")}</tbody></table></div></div>
  ${W.mine.length?`<div class="panel" data-c="amber"><h3>Your week</h3><p>${W.mine.map(g=>`<span class="wl ${g.won?"w":"l"}">${g.won?"W":"L"} ${g.sc}</span> vs ${tn(g.o)}`).join(" · ")}. NET ${W.myNet[0]} → ${W.myNet[1]}.</p></div>`:""}`;
}
// Award watch lists in the stats tab: national player of the year race plus defensive and freshman races.
function dpoyScore(p,tid){const s=p.s;if(s.g<Math.max(3,Math.floor(gamesPlayed(tid)*.6)))return -1;const g=s.g;const rc=record(tid);return (s.stl*1.6+s.blk*1.8+s.drb*.35)/g+rc.w/Math.max(1,rc.w+rc.l)*4+(p.at?(p.at.pdef+p.at.idef)*.1:0)}
function watchLists(){
  const any=S.results.length>0,all=allPlayers();
  const wooden=any?poyWatch(20).map(x=>({pid:x.p.id,tid:x.t.id})):(magData().poy.concat(magData().aa)).filter((x,i,a)=>a.findIndex(y=>y.pid===x.pid)===i).slice(0,20);
  const def=any?all.map(([p,t])=>({pid:p.id,tid:t.id,v:dpoyScore(p,t.id)})).filter(x=>x.v>0).sort((a,b)=>b.v-a.v).slice(0,8):[];
  const fr=any?all.filter(([p])=>p.yr===0).map(([p,t])=>({pid:p.id,tid:t.id,v:poyScore(p,t.id)})).filter(x=>x.v>0).sort((a,b)=>b.v-a.v).slice(0,8):[];
  const row=x=>{const p=PL[x.pid];return p?`<tr class="${x.tid===S.user?"me":""}"><td>${plink(p.id,p.n)} <span class="sub">${p.pos} · ${esc(T(x.tid).abbr)}</span></td><td class="sub hm">${esc(statLine(p))}</td></tr>`:""};
  const pw=(S.potw||[]).filter(x=>x.season===S.season).slice(-6).reverse();
  return `<div class="grid2"><div class="panel" data-c="amber"><h3>Wooden Award watch list</h3><div class="tw"><table class="tbl"><tbody>${wooden.map(row).join("")}</tbody></table></div></div>
    <div class="hubside">${def.length?`<div class="panel"><h3>Defensive Player of the Year race</h3><div class="tw"><table class="tbl"><tbody>${def.map(row).join("")}</tbody></table></div></div>`:""}
    ${fr.length?`<div class="panel"><h3>Freshman of the Year race</h3><div class="tw"><table class="tbl"><tbody>${fr.map(row).join("")}</tbody></table></div></div>`:""}
    ${pw.length?`<div class="panel"><h3>Players of the Week</h3><div class="tw"><table class="tbl"><tbody>${pw.map(x=>`<tr class="${x.tid===S.user?"me":""}"><td class="sub">Week ${x.week}</td><td>${PL[x.pid]?plink(x.pid,PL[x.pid].n):"Former player"} <span class="sub">${esc(T(x.tid).abbr)}</span></td></tr>`).join("")}</tbody></table></div></div>`:""}</div></div>`;
}
function awardExtras(){
  const all=allPlayers();
  const d=all.map(([p,t])=>({p,t,v:dpoyScore(p,t.id)})).filter(x=>x.v>0).sort((a,b)=>b.v-a.v)[0];
  const f=all.filter(([p])=>p.yr===0).map(([p,t])=>({p,t,v:poyScore(p,t.id)})).filter(x=>x.v>0).sort((a,b)=>b.v-a.v)[0];
  S.dpoy=d?{name:d.p.n,pos:d.p.pos,team:d.t.id,pid:d.p.id,line:`${f1(d.p.s.stl/d.p.s.g)} spg, ${f1(d.p.s.blk/d.p.s.g)} bpg`}:null;
  S.froy=f?{name:f.p.n,pos:f.p.pos,team:f.t.id,pid:f.p.id,line:statLine(f.p)}:null;
  if(S.dpoy){award(S.dpoy.pid,`${S.season} Defensive Player of the Year`);if(S.dpoy.team===S.user)news(`${S.dpoy.name} is the Defensive Player of the Year!`)}
  if(S.froy){award(S.froy.pid,`${S.season} Freshman of the Year`);if(S.froy.team===S.user)news(`${S.froy.name} is the National Freshman of the Year!`)}
}

// ===================== JUCO & INTERNATIONAL RECRUITS =====================
const JUCOS=["Hutchinson CC","Florida SouthWestern","Northwest Florida State","Moberly Area CC","Indian Hills CC","South Plains College","Chipola College","Southern Idaho","Coffeyville CC","Kilgore College"];
const COUNTRIES=[["Serbia","🇷🇸"],["France","🇫🇷"],["Australia","🇦🇺"],["Lithuania","🇱🇹"],["Spain","🇪🇸"],["Nigeria","🇳🇬"],["Canada","🇨🇦"],["Germany","🇩🇪"],["Senegal","🇸🇳"],["Greece","🇬🇷"],["Latvia","🇱🇻"],["Croatia","🇭🇷"]];
const INTL_FIRST=["Luka","Nikola","Mateo","Aleksa","Théo","Josh","Ousmane","Tadas","Dario","Killian","Moussa","Arturs","Lucas","Jonas","Dyson","Marko"];
const INTL_LAST=["Marić","Stanković","Moreau","Whitlock","Kazlauskas","Diallo","Jankauskas","Ortega","Ozoliņš","Babić","Ndiaye","Papadakis","Brandt","Okonkwo","Vasić","Lemieux"];
// Older, more polished prospects: JUCO transfers arrive as juniors, internationals as sophomores. Both play right away.
function makeVet(pos,kind){
  const me=T(S.user),[a,b]=HT[pos],jc=kind==="juco",ctry=jc?null:pick(COUNTRIES);
  const st=rnd()<.25?4:3,ovr=STAR_BASE[st]+(jc?7:5)+Math.floor(rnd()*5)-[0,1,3,5][CONF_TIER[me.conf]];
  const chance=clamp(.55+(me.pres-st+1)*.15+S.coach.rec*.06+fac("rec")*.05,.1,.97);
  return {pos,st,kind,yr:jc?2:1,from:jc?pick(JUCOS):ctry[0],flag:jc?"🎓":ctry[1],ar:Math.floor(rnd()*ARCH[pos].length),ht:a+Math.floor(rnd()*(b-a+1))+(jc?0:1),ovr,
    n:jc?genName():pick(INTL_FIRST)+" "+pick(INTL_LAST),chance:Math.round(chance*100)/100,cost:jc?5:4,status:"open"};
}
const vetTag=c=>c.kind?`<span class="tag ${c.kind==="juco"?"":"amber"}">${c.flag} ${c.kind==="juco"?"JUCO":"International"} · ${esc(c.from)} · arrives as ${YRS[c.yr]}</span>`:"";

// ===================== STRENGTH OF SCHEDULE =====================
// Average strength of every opponent (results-adjusted rating), split four ways: overall, played, remaining, non-conference.
function sosData(){
  const RD=rankData();if(RD.sd)return RD.sd;
  const ids=S.teams.map(t=>t.id),str=RD.str,P={},R={},NC={};ids.forEach(i=>{P[i]=[];R[i]=[];NC[i]=[]});
  for(const g of S.results){P[g.h].push(g.a);P[g.a].push(g.h)}
  if(S.schedule){
    if(S.phase==="regular")for(let d=S.day;d<DAYS;d++)for(const [h,a] of S.schedule[d]){R[h].push(a);R[a].push(h)}
    for(const day of S.schedule)for(const [h,a] of day)if(T(h).conf!==T(a).conf){NC[h].push(a);NC[a].push(h)}
  }
  const avg=L=>L.length?L.reduce((s,x)=>s+str[x],0)/L.length:null;
  const val={full:{},played:{},rem:{},nc:{}},opNet={};
  ids.forEach(i=>{const all=P[i].concat(R[i]);val.full[i]=avg(all);val.played[i]=avg(P[i]);val.rem[i]=avg(R[i]);val.nc[i]=avg(NC[i]);
    opNet[i]=all.length?Math.round(all.reduce((s,x)=>s+RD.netRank[x],0)/all.length):null});
  const rank={};for(const k in val){rank[k]={};ids.filter(i=>val[k][i]!=null).sort((a,b)=>val[k][b]-val[k][a]).forEach((id,j)=>rank[k][id]=j+1)}
  return RD.sd={val,rank,opNet,n:{played:P,rem:R}};
}
const sosR=(id,k="full")=>sosData().rank[k][id];
function sosClass(r){const n=S.teams.length;return r==null?"":r<=Math.ceil(n*.15)?"good":r>n*.75?"bad":""}
function sosTag(id,k="full"){const r=sosR(id,k);return r==null?'<span class="sub">—</span>':`<span class="sos ${sosClass(r)}">${r}</span>`}
function sosPanel(id){
  const D=sosData(),n=S.teams.length,u=id,t=(k,l,sub)=>{const r=D.rank[k][u];return `<div><span class="big ${sosClass(r)}">${r!=null?"#"+r:"—"}</span><span>${l}${sub?` <small>${sub}</small>`:""}</span></div>`};
  const rem=D.n.rem[u].length;
  return `<div class="panel" data-c="blue"><h3>Strength of schedule</h3><div class="statgrid sosg">
    ${t("full","Overall",`of ${n}`)}${t("played","Played so far",`${D.n.played[u].length} games`)}${S.phase==="regular"?t("rem","Still to play",`${rem} games`):""}${t("nc","Non-conference")}
    <div><span class="big">${D.opNet[u]??"—"}</span><span>Opponents' average NET rank</span></div></div>
    <p class="muted" style="font-size:13px">Lower is tougher. The committee rewards a hard schedule through the NET and Quad 1 games, and punishes a soft non-conference slate. Green is a top-15% schedule, red is bottom quarter.</p></div>`;
}
function tabSOS(toggle){
  const D=sosData(),RD=rankData(),ids=S.teams.map(t=>t.id).filter(i=>D.rank.full[i]!=null).sort((a,b)=>D.rank.full[a]-D.rank.full[b]),list=ids.slice(0,50);
  if(!list.includes(S.user))list.push(S.user);
  return `<div class="panel"><div class="row" style="justify-content:space-between"><h3>Strength of schedule</h3>${toggle}</div><div class="tw"><table class="tbl"><thead><tr><th class="n">SOS</th><th>Team</th><th class="n">Record</th><th class="n">Opp. NET</th><th class="n hm">Played</th><th class="n hm">Left</th><th class="n">Non-conf</th><th class="n hm">Quad 1</th><th class="n hm">NET</th></tr></thead><tbody>
  ${list.map(id=>`<tr class="${id===S.user?"me":""}"><td class="n">${D.rank.full[id]}</td><td>${teamCell(id)}</td><td class="n">${recStr(id)}</td><td class="n">${D.opNet[id]??"—"}</td><td class="n hm">${sosTag(id,"played")}</td><td class="n hm">${S.phase==="regular"?sosTag(id,"rem"):"—"}</td><td class="n">${sosTag(id,"nc")}</td><td class="n hm">${quadStr(id).q1}</td><td class="n hm">${RD.netRank[id]}</td></tr>`).join("")}
  </tbody></table></div><p class="muted" style="font-size:13px">Ranked by the average strength of every opponent on the schedule, including games not played yet. Opponent strength updates as results come in.</p></div>`;
}

// ===================== SELECTION SUNDAY SHOW =====================
// A broadcast-style reveal: the No. 1 seeds, then each region's bracket, the bubble, and finally your fate.
let selTimer=null;
const SEL_LAST=7;
function slotIds(x){const N=S.ncaa;if(x==null)return [];if(x>=0)return [x];const g=N.ff[-x-1];return g?[g.h,g.a]:[]}
function regionMatchups(r){const N=S.ncaa,out=[];for(let k=0;k<16;k+=2)out.push({a:slotIds(N.f64[r*16+k]),b:slotIds(N.f64[r*16+k+1]),sa:SEED_ORDER[k],sb:SEED_ORDER[k+1]});return out}
function regionStrength(r){const N=S.ncaa,top=Object.keys(N.seed).map(Number).filter(id=>N.reg[id]===r&&N.seed[id]<=4);return top.reduce((s,id)=>s+ovr(T(id)),0)/Math.max(1,top.length)}
function selShow(){const N=S.ncaa;if(!S.selShow||S.selShow.season!==S.season)S.selShow={season:S.season,done:false,step:0,auto:false};if(S.selShow.step==null)S.selShow.step=0;return S.selShow}
function selLoop(){clearTimeout(selTimer);const X=S&&S.phase==="selection"?selShow():null;if(!X||!X.auto)return;
  selTimer=setTimeout(()=>{const Y=S&&S.phase==="selection"?selShow():null;if(!Y||!Y.auto)return;if(Y.step<SEL_LAST){Y.step++;if(Y.step>=SEL_LAST)Y.auto=false;save();render();selLoop()}},X.step>=2&&X.step<=5?6500:4200)}
function selName(ids,seed,i){
  const u=S.user;return ids.length>1?`<div class="selt ${ids.includes(u)?"me":""}"><span class="seed">${seed}</span><span>${ids.map(id=>`<b>${esc(T(id).name)}</b>`).join(" / ")} <small>First Four</small></span></div>`
    :ids.length?`<div class="selt ${ids[0]===u?"me":""}"><span class="seed">${seed}</span>${badge(T(ids[0]))}<b>${esc(T(ids[0]).name)}</b><small>${recStr(ids[0])}</small></div>`:"";
}
function renderSelection(){
  const N=S.ncaa,X=selShow(),st=X.step,u=S.user,me=T(u),s=N.seed[u],reg=N.reg[u];
  const strengths=[0,1,2,3].map(regionStrength),death=strengths.indexOf(Math.max(...strengths));
  const ctrl=`<div class="row selctl">${st<SEL_LAST?`<button class="btn" data-act="selAuto">${X.auto?"Pause the show":st===0?"Start the show":"Resume"}</button><button class="btn ghost" data-act="selNext">Next</button><button class="btn ghost" data-act="selAll">Skip to the end</button>`:`<button class="btn big" data-act="startNcaa">To the bracket</button>`}</div>`;
  const dots=`<div class="seldots" aria-label="Show progress">${["Intro","No. 1 seeds",...REGIONS,"Bubble","Your fate"].map((l,i)=>`<span class="${i<=st?"on":""}" title="${l}"></span>`).join("")}</div>`;
  let body="";
  if(st===0){
    body=`<div class="selstage"><div class="eyebrow">Live · ${esc(fmtDate(new Date(Date.UTC(S.season,2,15))))}</div><h1>Selection Sunday</h1>
      <p>The committee has seeded all 68 teams. ${N.autos.length} conference champions are in. ${68-N.autos.length} at-large bids went to the best of the rest by NET, schedule strength and Quad 1 wins.</p>
      <div class="selwait" style="--c1:${me.c1}">${logo(me)}<div><b>${esc(me.name)}</b><span>${recStr(u)} · NET No. ${netOf(u)} · SOS No. ${sosR(u)}</span><span class="pulse">Waiting to hear your name…</span></div></div></div>`;
  } else if(st===1){
    const ones=[0,1,2,3].map(r=>({r,id:slotIds(N.f64[r*16])[0]})).filter(x=>x.id!=null).sort((a,b)=>netOf(a.id)-netOf(b.id));
    body=`<div class="selstage"><div class="eyebrow">The top line</div><h1>No. 1 seeds</h1><div class="onesd">${ones.map((x,i)=>`<div class="selm" style="--i:${i}">${badge(T(x.id))}<span><b>${esc(T(x.id).name)}</b><br><span class="sub">${i===0?"Overall No. 1 seed · ":""}${REGIONS[x.r]} · ${recStr(x.id)}</span></span></div>`).join("")}</div>
      ${ones.some(x=>x.id===u)?`<div class="selcall selm" style="--i:4;--c1:${me.c1}">${esc(me.name)} are a No. 1 seed!</div>`:""}</div>`;
  } else if(st<=5){
    const r=st-2,M=regionMatchups(r),mineAt=M.findIndex(m=>m.a.includes(u)||m.b.includes(u));
    body=`<div class="selstage"><div class="eyebrow">Region ${r+1} of 4${r===death?" · Region of death":""}</div><h1>The ${REGIONS[r]} Region</h1>
      <div class="selreg">${M.map((m,i)=>`<div class="selm selpair" style="--i:${i}">${selName(m.a,m.sa)}${selName(m.b,m.sb)}</div>`).join("")}</div>
      ${mineAt>=0?`<div class="selcall selm" style="--i:${mineAt+1.5};--c1:${me.c1}">Your name is called! ${esc(me.name)} are the No. ${s} seed in the ${REGIONS[r]}.</div>`:""}
      ${r===death?`<p class="muted selm" style="--i:9">The ${REGIONS[r]} has the strongest top four seeds in the field.</p>`:""}</div>`;
  } else if(st===6){
    const bids={};Object.keys(N.seed).forEach(id=>{const c=CONFS[T(+id).conf];bids[c]=(bids[c]||0)+1});
    const top=Object.entries(bids).sort((a,b)=>b[1]-a[1]).slice(0,6),snub=N.firstOut[0];
    body=`<div class="selstage"><div class="eyebrow">On the bubble</div><h1>Last in, first out</h1>
      <div class="grid2" style="width:100%;text-align:left"><div class="panel selm" style="--i:0"><h3>Last four in</h3>${N.lastIn.map(id=>`<p class="${id===u?"sec-good":""}">${esc(T(id).name)} <span class="sub">${recStr(id)} · NET ${netOf(id)} · SOS ${sosR(id)}</span></p>`).join("")}<p class="sub">They meet in the First Four in Dayton.</p></div>
        <div class="panel selm" style="--i:1"><h3>First four out</h3>${N.firstOut.map(id=>`<p class="${id===u?"sec-bad":""}">${esc(T(id).name)} <span class="sub">${recStr(id)} · NET ${netOf(id)} · SOS ${sosR(id)}</span></p>`).join("")}${snub!=null?`<p class="sub">Biggest snub: ${esc(T(snub).name)}${sosR(snub)>S.teams.length*.6?". A soft schedule did them in.":"."}</p>`:""}</div></div>
      <div class="panel selm" style="--i:2;width:100%;text-align:left"><h3>Bids by conference</h3><div class="bids">${top.map(([c,n])=>`<div><b>${n}</b><span>${esc(c)}</span></div>`).join("")}</div></div></div>`;
  } else {
    let oppTxt="";if(s){const i=N.f64.indexOf(u);if(i>=0){const j=i%2?i-1:i+1,o=slotIds(N.f64[j]);oppTxt=o.length>1?`a First Four winner (${o.map(id=>T(id).name).join(" or ")})`:o.length?`No. ${N.seed[o[0]]} ${T(o[0]).name}`:""}else{const ff=N.ff.find(g=>g.h===u||g.a===u);oppTxt=ff?`${T(ff.h===u?ff.a:ff.h).name} in the First Four`:""}}
    body=`<div class="selstage"><div class="eyebrow">Your fate</div>
      <div class="selfate selm" style="--i:0;--c1:${me.c1}">${s?`<span class="eyebrow" style="color:#ffd34d">You're dancing</span><b>No. ${s} seed · ${REGIONS[reg]} Region</b><span>${N.ff.some(g=>g.h===u||g.a===u)?"First Four":"First round"} vs ${esc(oppTxt)}${N.autos.includes(u)?" · Automatic bid":" · At-large bid"}</span>`
        :`<span class="eyebrow" style="color:#ffd34d">Left out</span><b>${esc(me.name)} miss the tournament</b><span>${N.firstOut.includes(u)?"One of the first four teams out.":`Final NET No. ${netOf(u)}.`} Schedule strength No. ${sosR(u)}.</span>`}</div>
      ${sosPanel(u)}</div>`;
  }
  app.innerHTML=`<div class="selshow"><div class="row" style="justify-content:space-between;width:100%"><span class="eyebrow">${seasonLabel(S.season)} · Selection Sunday Live</span>${dots}</div>${body}${ctrl}</div>`;
}

// ===================== RECRUITING RANKINGS =====================
// Every incoming freshman gets a national and position rank. Team classes are scored by stars and quality.
const rScore=p=>p.ovr+p.st*1.5+(p.ht-HT[p.pos][0])*.15;
const newcomer=(p,year)=>(p.yr===0&&!p.tr&&!p.kind)||(p.kind&&p.joined===year);
function rankRecruits(year){
  const list=allPlayers().filter(([p])=>p.yr===0&&!p.tr&&!p.kind).sort((a,b)=>rScore(b[0])-rScore(a[0])),pc={};
  list.forEach(([p],i)=>{pc[p.pos]=(pc[p.pos]||0)+1;p.rr=i+1;p.prr=pc[p.pos];p.rry=year});
  return list.slice(0,100).map(([p,t])=>({pid:p.id,tid:t.id}));
}
function buildClassRank(year){
  const top100=rankRecruits(year),list=classRankings(null,year),myRank=list.findIndex(x=>x.tid===S.user)+1;
  S.classRank={season:year,list,myRank,top100};
  S.classHist=(S.classHist||[]).filter(h=>h.season!==year).concat({season:year,rank:myRank,team:S.user}).slice(-20);
}
function projRank(c){const sc=c.ovr+c.st*1.5+(c.ht-HT[c.pos][0])*.15;let n=1;for(const t of S.teams)for(const p of t.roster)if(p.yr===0&&!p.tr&&!p.kind&&rScore(p)>sc)n++;return n}
function projTag(c){if(c.kind)return "";const r=projRank(c);return r<=100?`<span class="tag ${r<=25?"amber":""}">Proj. No. ${r} nationally</span>`:'<span class="sub">Unranked</span>'}
function recTag(p){return p.rr&&p.rry===S.season&&p.rr<=100?` <span class="tag ${p.rr<=25?"amber":""}">No. ${p.rr} recruit</span>`:""}
function classTable(list,limit){
  const mineAt=list.findIndex(x=>x.tid===S.user),rows=list.slice(0,limit);if(mineAt>=limit)rows.push(list[mineAt]);
  return `<div class="tw"><table class="tbl"><thead><tr><th class="n">#</th><th>Program</th><th class="n">Signees</th><th>Stars</th><th class="hm">Top signee</th><th class="n">Score</th></tr></thead><tbody>${rows.map(x=>{const i=list.indexOf(x),top=x.top&&PL[x.top]?PL[x.top]:null;
    return `<tr class="${x.tid===S.user?"me":""}"><td class="n">${i+1}</td><td>${teamCell(x.tid)}</td><td class="n">${x.n}</td><td class="sub">${[5,4,3].map(k=>x.st[k]?`${x.st[k]}× ${k}★`:"").filter(Boolean).join(", ")||"—"}</td><td class="hm">${top?`${plink(top.id,top.n)} <span class="sub">${top.pos}${top.rr&&top.rry===S.classRank.season?` · No. ${top.rr}`:""}</span>`:'<span class="sub">—</span>'}</td><td class="n">${x.score}</td></tr>`}).join("")}</tbody></table></div>`;
}
function tabRecruiting(toggle){
  if(!S.classRank||S.classRank.season!==S.season||!S.classRank.top100)buildClassRank(S.season);
  const C=S.classRank,H=(S.classHist||[]).slice().reverse();
  return `<div class="panel" data-c="amber"><div class="row" style="justify-content:space-between"><h3>Class of ${C.season} · team rankings</h3>${toggle}</div>
    <p class="muted" style="font-size:13.5px">Freshmen, JUCO and international signees who joined for ${seasonLabel(C.season)}. Five-stars count the most. ${esc(T(S.user).name)}: No. ${C.myRank} of ${C.list.length}.</p>${classTable(C.list,25)}</div>
  <div class="panel"><h3>Top 100 prospects · Class of ${C.season}</h3><div class="tw"><table class="tbl"><thead><tr><th class="n">#</th><th>Player</th><th class="n">Pos</th><th class="n hm">Ht</th><th>School</th><th class="n">OVR</th></tr></thead><tbody>
    ${C.top100.map((x,i)=>{const p=PL[x.pid];if(!p)return "";const t=S.teams.find(tt=>tt.roster.includes(p))||T(x.tid);return `<tr class="${t.id===S.user?"me":""}"><td class="n">${i+1}</td><td>${plink(p.id,p.n)} <span class="stars" style="font-size:12px">${"★".repeat(p.st)}</span><div class="sub">${esc(archName(p))} · No. ${p.prr} ${p.pos}</div></td><td class="n">${p.pos}</td><td class="n hm">${htStr(p.ht)}</td><td>${badge(t)}</td><td class="n">${p.ovr}</td></tr>`}).join("")}
  </tbody></table></div></div>
  ${H.length?`<div class="panel"><h3>Your recruiting history</h3><div class="tw"><table class="tbl"><tbody>${H.map(h=>`<tr><td class="num">Class of ${h.season}</td><td>${badge(T(h.team))}</td><td class="n">No. ${h.rank}</td></tr>`).join("")}</tbody></table></div></div>`:""}`;
}

// ===================== PLAYER BADGES =====================
// Earned from a season's production or elite skills. Each one changes the sim, and a player can carry up to three.
const BADGES={
  range:["🎯","Deep Range","+1.5% from three"],finisher:["💪","Finisher","+2% at the rim"],clutch:["🧊","Clutch Shooter","+3% on shots late in close games"],
  lock:["🔒","Lockdown Defender","The man he guards shoots 2% worse"],blocker:["🖐️","Shot Blocker","+3% block chance"],glass:["🧱","Glass Cleaner","Grabs 40% more rebounds"],
  general:["🧠","Floor General","5% fewer team turnovers while he plays, and more assists"],hawk:["🦅","Ball Hawk","60% more steals"],ft:["🎳","Free Throw Ace","+6% at the line"],iron:["🛡️","Iron Man","Half as likely to get hurt"],
};
const hasB=(p,k)=>!!(p&&p.bd&&p.bd.includes(k));
const badgeChips=p=>(p.bd||[]).map(k=>`<span class="bdg" title="${esc(BADGES[k][1])}: ${esc(BADGES[k][2])}">${BADGES[k][0]} ${esc(BADGES[k][1])}</span>`).join("");
const badgeIcons=p=>(p.bd||[]).map(k=>BADGES[k][0]).join("");
function badgeCandidates(p,useStats){
  const a=k=>attrVal(p,k),s=p.s,g=Math.max(1,s.g),out=[];
  if(useStats&&s.g>=10){
    if(s.tpm>=55&&s.tpm/Math.max(1,s.tpa)>=.37)out.push("range");if(s.fta>=60&&s.ftm/s.fta>=.82)out.push("ft");
    if(s.blk/g>=1.8)out.push("blocker");if(s.stl/g>=1.6)out.push("hawk");if((s.orb+s.drb)/g>=8.5)out.push("glass");if(s.ast/g>=5)out.push("general");
    if(a("ins")>=84&&s.pts/g>=12)out.push("finisher");if(s.g>=30&&rnd()<.15)out.push("iron");if(p.yr>=2&&p.ovr>=84&&rnd()<.3)out.push("clutch");
  }
  if(a("thr")>=88)out.push("range");if(a("idef")>=90)out.push("blocker");if(a("reb")>=90)out.push("glass");if(a("pas")>=88)out.push("general");if(a("pdef")>=88)out.push("lock");if(a("ins")>=90)out.push("finisher");
  return [...new Set(out)].filter(k=>!hasB(p,k));
}
function earnBadges(initial){
  for(const t of S.teams)for(const p of t.roster){
    p.bd=p.bd||[];if(p.bd.length>=3)continue;const c=badgeCandidates(p,!initial);if(!c.length)continue;
    if(rnd()>(initial?.5:.6))continue;const k=pick(c);p.bd.push(k);
    if(t.id===S.user&&!initial)news(`${p.n} earned the ${BADGES[k][1]} badge ${BADGES[k][0]}.`);
  }
}
function gameBadges(g){const B={};for(const id of [g.home,g.away])for(const p of T(id).roster)if(p.bd&&p.bd.length)B[p.id]=new Set(p.bd);g.bd=B}
const hasGB=(g,p,k)=>!!(p&&g.bd&&g.bd[p.id]&&g.bd[p.id].has(k));

// ===================== TESTING THE WATERS =====================
// Your early entrants go through the draft process. Make a pitch and some of them come back.
function twReturnChance(x){const base=x.proj<=10?.1:x.proj<=30?.3:x.proj<=60?.55:.75,p=PL[x.pid];return clamp(base+((p&&p.rel!=null?p.rel:60)-60)*.005+(x.pitch==="role"?.22:x.pitch==="stock"?(x.proj>30?.3:.05):0),.03,.95)}
const TW_PITCH={role:["Promise a bigger role","He'd be the focal point next season. Works on anyone."],stock:["Show him his draft stock","Be honest about where he'd go. Convincing if he'd slip to the second round or go undrafted."],bless:["Give your blessing","Support his dream. He leaves, but recruits hear about it (+2 recruiting points)."]};
function twPitch(pid,k){const O=S.off,x=(O.tw||[]).find(z=>z.pid===pid);if(!x||x.status!=="testing"||x.pitch)return;x.pitch=k;if(k==="bless"){x.status="left";O.points+=2;twLeave(x)}
  else if(k==="role"&&PL[pid])relAdj(PL[pid],5)}
function twLeave(x){
  const O=S.off,me=T(S.user),p=PL[x.pid];if(!p)return;const i=me.roster.indexOf(p);if(i<0)return;
  me.openSlots=(me.openSlots||[]).concat(i);O.board.push({i,pos:p.pos,signed:null,cands:boardStars().map(st=>makeProspect(p.pos,st)).concat([makeVet(p.pos,"juco"),makeVet(p.pos,"intl")])});
  O.departed.push({name:p.n,pos:p.pos,ovr:p.ovr,why:"Declared for the NBA draft",pid:p.id});
  if(x.proj<=60){p.draft={y:S.season,round:x.proj<=30?1:2,pick:x.proj};O.draft.push({name:p.n,pos:p.pos,round:p.draft.round,pick:x.proj})}
  S.alumni.push({id:p.id,eid:p.eid,n:p.n,pos:p.pos,no:p.no,ht:p.ht,st:p.st,ovr:p.ovr,car:p.car||[],aw:p.aw||[],left:"Declared for the NBA draft",draft:p.draft||null,until:S.season});
  news(`${p.n} is keeping his name in the NBA draft${p.draft?` (projected No. ${x.proj})`:""}.`);
}
function twResolve(){
  const O=S.off;for(const x of O.tw||[]){if(x.status!=="testing")continue;
    if(rnd()<twReturnChance(x)){x.status="returned";const p=PL[x.pid];if(p){delete p.draft;relAdj(p,4);news(`${p.n} pulled out of the NBA draft and is coming back!`)}}
    else{x.status="left";twLeave(x)}}
}
function twStep(O){
  return `<div class="panel" data-c="amber"><h3>Testing the waters</h3><p>${O.tw.length} of your players entered the NBA draft process but can still pull out. You get one pitch per player. Their decisions come in when you move on.</p></div>
  <div class="grid2">${O.tw.map(x=>{const p=PL[x.pid];if(!p)return "";const ch=Math.round(twReturnChance(x)*100);return `<div class="slot ${x.status==="returned"?"done":""}">
    <div class="row" style="justify-content:space-between"><b>${plink(p.id,p.n)} <span class="sub">${p.pos} · ${YRS[Math.max(0,p.yr-1)]} · ${p.ovr} OVR</span></b>${badgeIcons(p)}</div>
    <p class="sub">Projected pick: ${x.proj<=60?`No. ${x.proj} (round ${x.proj<=30?1:2})`:"Undrafted"} · Mood: ${relLabel(relInit(p).rel)} · ${x.status==="testing"?`${ch}% chance he returns`:x.status==="returned"?"Coming back":"Gone to the draft"}</p>
    ${x.status==="testing"&&!x.pitch?`<div class="row">${Object.entries(TW_PITCH).map(([k,[l,d]])=>`<button class="small-btn" data-act="twPitch" data-id="${p.id}" data-k="${k}" title="${esc(d)}">${l}</button>`).join("")}</div>`:x.pitch?`<span class="tag">${esc(TW_PITCH[x.pitch][0])}</span>`:""}
  </div>`}).join("")}</div>
  <p class="muted" style="font-size:13px">${Object.values(TW_PITCH).map(([l,d])=>`<b>${l}</b>: ${d}`).join(" ")}</p>`;
}

// ===================== MIDNIGHT MADNESS =====================
const DUNKS=["between-the-legs","360 windmill","off-the-backboard alley-oop","free-throw-line takeoff","reverse jam over a teammate","tomahawk off one foot","double-pump reverse","behind-the-back slam"];
const mmOpen=()=>S.phase==="regular"&&S.results.length===0&&(!S.mm||S.mm.season!==S.season);
function runMidnightMadness(){
  const t=T(S.user),cands=t.roster.slice().sort((a,b)=>attrVal(b,"ath")-attrVal(a,"ath")).slice(0,4);
  const dunk=cands.map(p=>{const one=()=>clamp(Math.round(33+(attrVal(p,"ath")-70)*.3+rnd()*13),30,50);const r=[one(),one()];return {pid:p.id,r,tot:r[0]+r[1],d:[pick(DUNKS),pick(DUNKS)],one}}).sort((a,b)=>b.tot-a.tot);
  // A tie at the top goes to a dunk-off: one more dunk each until somebody wins.
  let off=null;if(dunk[1]&&dunk[0].tot===dunk[1].tot){let x,y,n=0;do{x=dunk[0].one();y=dunk[1].one()}while(x===y&&n++<10);if(y>x)[dunk[0],dunk[1]]=[dunk[1],dunk[0]];off=[Math.max(x,y),Math.min(x,y)]}
  dunk.forEach(d=>delete d.one);
  const st=starters(t),bench=t.roster.filter(p=>!st.includes(p)),avg=L=>L.reduce((s,p)=>s+p.ovr,0)/Math.max(1,L.length);
  const blue=Math.round(34+(avg(st)-70)*.4+rnd()*8),white=Math.round(28+(avg(bench)-70)*.4+rnd()*8);
  const mvp=pick(white>blue?bench:st);
  const att=Math.round(t.cap*clamp(.55+t.pres*.07+(rankOf(S.user)<=25?.1:0),.4,1));
  const hype=clamp(Math.round(3+t.pres+(rankOf(S.user)<=25?2:0)+(dunk[0].r.includes(50)?1:0)+rnd()*2),1,10);
  S.mm={season:S.season,dunk,off,blue,white,mvp:mvp?mvp.id:null,att,hype,bank:1+Math.floor(hype/3)};
  if(PL[dunk[0].pid])award(dunk[0].pid,`${S.season} Midnight Madness dunk champion`);
  news(`Midnight Madness: ${att.toLocaleString("en-US")} fans packed ${t.arena}. ${PL[dunk[0].pid]?PL[dunk[0].pid].n:""} won the dunk contest. Hype ${hype}/10.`);
}
function mmCard(){
  if(mmOpen())return `<div class="panel event mm"><div class="row" style="justify-content:space-between"><h3>Midnight Madness</h3><span class="tag amber">Preseason</span></div><p>Open the doors at midnight: a dunk contest, the Blue-White scrimmage and your first look at the team. A big night builds hype, which brings extra recruiting points next offseason and a louder home opener.</p><div class="row"><button class="btn" data-act="mm">Host Midnight Madness</button></div></div>`;
  const M=S.mm;if(!M||M.season!==S.season||S.results.length>3)return "";
  return `<div class="panel mm" data-c="amber"><div class="row" style="justify-content:space-between"><h3>Midnight Madness</h3><span class="tag amber">Hype ${M.hype}/10</span></div>
    <p class="sub">${M.att.toLocaleString("en-US")} fans · +${M.bank} recruiting points next offseason</p>
    <div class="tw"><table class="tbl"><thead><tr><th>Dunk contest</th><th class="n">Dunk 1</th><th class="n">Dunk 2</th><th class="n">Total</th></tr></thead><tbody>${M.dunk.map((d,i)=>`<tr class="${i?"":"me"}"><td>${i?"":"🏆 "}${PL[d.pid]?plink(d.pid,PL[d.pid].n):"Former player"}<div class="sub">${esc(d.d[0])}, ${esc(d.d[1])}</div></td><td class="n">${d.r[0]===50?"<b>50!</b>":d.r[0]}</td><td class="n">${d.r[1]===50?"<b>50!</b>":d.r[1]}</td><td class="n"><b>${d.tot}</b></td></tr>`).join("")}</tbody></table></div>
    ${M.off?`<p class="sub">Tied at ${M.dunk[0].tot}. Dunk-off: ${M.off[0]} to ${M.off[1]}.</p>`:""}
    <p>Blue-White scrimmage: <b>Blue (starters) ${M.blue}, White (bench) ${M.white}</b>.${M.mvp&&PL[M.mvp]?` MVP: ${plink(M.mvp,PL[M.mvp].n)}.`:""}</p></div>`;
}
const mmCrowd=gm=>S.mm&&S.mm.season===S.season&&S.mm.hype>=6&&gm.h===S.user&&!S.results.some(r=>r.h===S.user&&r.type==="reg")?.003:0;

// ===================== EXHIBITIONS & SECRET SCRIMMAGES =====================
const D2=[["Northwest Missouri State","NWMS","#4F2D7F","#FFFFFF"],["Ferris State","FSU2","#CC0033","#FFCC00"],["Nova Southeastern","NSU2","#003F87","#9D9D9D"],["West Texas A&M","WTAM","#4E1D2B","#FFFFFF"],["Lincoln Memorial","LMU2","#003366","#8D734A"],["Augustana","AUG","#002F6C","#FFC72C"],["Hillsdale","HILL","#002855","#FFFFFF"],["Saint Anselm","SAC2","#003DA5","#FFFFFF"],["Indiana (Pa.)","IUP","#981E32","#71706F"],["Cal State Dominguez Hills","CSDH","#981E32","#FFD200"]];
const exhOpen=()=>S.phase==="regular"&&S.results.length===0;
function exhChoices(){
  S.exhOpts=S.exhOpts&&S.exhOpts.season===S.season&&S.exhOpts.u===S.user?S.exhOpts:null;if(S.exhOpts)return S.exhOpts;
  const u=S.user,me=ovr(T(u)),onSched=new Set();for(const d of S.schedule)for(const [h,a] of d){if(h===u)onSched.add(a);if(a===u)onSched.add(h)}
  const d1=shuffle(S.teams.filter(t=>t.id!==u&&!onSched.has(t.id)&&Math.abs(ovr(t)-me)<=6).map(t=>t.id)).slice(0,3);
  return S.exhOpts={season:S.season,u,d2:shuffle(D2.slice()).slice(0,3),d1};
}
function playExhibition(kind,k){
  S.exh=S.exh&&S.exh.season===S.season?S.exh:{season:S.season,list:[]};if(S.exh.list.some(x=>x.kind===kind))return;
  const u=S.user,O=exhChoices();let oppId,temp=null;
  if(kind==="d2"){const r=O.d2[k];if(!r)return;temp=makeTeam([r[0],r[1],r[2],r[3],50+Math.floor(rnd()*7),T(u).conf,"Home gym",3000,2],S.teams.length);S.teams.push(temp);oppId=temp.id}
  else{oppId=O.d1[k];if(oppId==null)return}
  const g=newGame({h:u,a:oppId,neutral:kind==="d1",type:"exh",label:kind==="d1"?"Secret scrimmage":"Exhibition"},true);let n=0;while(!g.over&&n++<2000)step(g);DCC=null;
  const top=Object.entries(g.box).map(([pid,b])=>({pid:+pid,b,v:gameScore(b)})).filter(x=>T(u).roster.some(p=>p.id===x.pid)).sort((a,b)=>b.v-a.v).slice(0,3).map(x=>({pid:x.pid,line:boxLine(x.b)}));
  const name=T(oppId).name,abbr=T(oppId).abbr,c1=T(oppId).c1;
  if(temp)S.teams.pop();
  const P=prac();P.cond=clamp(P.cond+3,0,100);
  S.exh.list.push({kind,name,abbr,c1,us:g.score[u],them:g.score[oppId],ot:Math.max(0,g.half-2),top});
  news(`${kind==="d1"?"Secret scrimmage":"Exhibition"}: ${T(u).abbr} ${g.score[u]}, ${name} ${g.score[oppId]}. It doesn't count, but the coaches learned a lot.`);
}
function exhCard(){
  if(!exhOpen())return "";const O=exhChoices(),done=(S.exh&&S.exh.season===S.season?S.exh.list:[]),has=k=>done.find(x=>x.kind===k);
  const res=x=>`<p><span class="wl ${x.us>x.them?"w":"l"}">${x.us>x.them?"W":"L"} ${x.us}-${x.them}${x.ot?" OT":""}</span> vs ${esc(x.name)} <span class="sub">· ${x.top.map(t=>PL[t.pid]?`${esc(PL[t.pid].n.split(" ").pop())} ${esc(t.line)}`:"").join(" · ")}</span></p>`;
  return `<div class="panel"><div class="row" style="justify-content:space-between"><h3>Preseason games</h3><span class="tag">Don't count</span></div>
    <p class="muted" style="font-size:13.5px">Tune up before the opener. Results don't count toward your record or stats, and each game adds a little conditioning.</p>
    <div class="exh"><div><span class="eyebrow">Exhibition vs a Division II school</span>${has("d2")?res(has("d2")):`<div class="row">${O.d2.map((r,i)=>`<button class="small-btn" data-act="exh" data-kind="d2" data-k="${i}">${esc(r[0])}</button>`).join("")}</div>`}</div>
    <div><span class="eyebrow">Secret scrimmage vs a D-I team</span>${has("d1")?res(has("d1")):`<div class="row">${O.d1.map((id,i)=>`<button class="small-btn" data-act="exh" data-kind="d1" data-k="${i}">${esc(T(id).name)} · ${ovr(T(id))} OVR</button>`).join("")}</div><p class="sub">Behind closed doors, no fans, no media.</p>`}</div></div></div>`;
}

// ===================== CONFERENCE REALIGNMENT =====================
// Rising programs get invited up a level. Conferences swap members so every league keeps its size.
const movedRecently=id=>(S.realign||[]).some(m=>(m.tid===id||m.swap===id)&&S.season-m.season<3);
function weakMember(c){const RD=rankData();return S.teams.filter(t=>t.conf===c&&t.id!==S.user&&!movedRecently(t.id)&&RD.netRank[t.id]>=90&&t.pres<=2.8).sort((a,b)=>a.pres-b.pres||RD.netRank[b.id]-RD.netRank[a.id])[0]}
function realignTargets(t){const tier=CONF_TIER[t.conf];return shuffle(CONFS.map((_,i)=>i).filter(i=>CONF_TIER[i]<tier&&CONF_TIER[i]>=tier-1)).map(c=>{const w=weakMember(c);return w?{c,weak:w.id}:null}).filter(Boolean)}
function swapConf(a,b){const ta=T(a),tb=T(b),c=ta.conf;ta.conf=tb.conf;tb.conf=c}
function runRealignment(){
  const RD=rankData(),moves=[],u=S.user;let invite=null;
  const rising=S.teams.filter(t=>CONF_TIER[t.conf]>=1&&!movedRecently(t.id)&&RD.netRank[t.id]<=22&&t.pres>=2.6).sort((a,b)=>RD.netRank[a.id]-RD.netRank[b.id]);
  let n=0;
  for(const t of rising){
    if(n>=2)break;const opts=realignTargets(t);if(!opts.length)continue;
    if(t.id===u){invite={...opts[0],why:"after a big season"};continue}
    if(rnd()>.45)continue;const from=t.conf,{c,weak}=opts[0];swapConf(t.id,weak);n++;
    moves.push({tid:t.id,from,to:c,swap:weak,txt:`${t.name} leave the ${CONFS[from]} for the ${CONFS[c]}. ${T(weak).name} move to the ${CONFS[from]} in the swap.`});
  }
  S.realign=(S.realign||[]).concat(moves.map(m=>({season:S.season,...m}))).slice(-30);
  moves.forEach(m=>wire("Realignment",m.txt));
  return {moves,invite};
}
function realignHTML(O){
  const me=T(S.user),I=O.invite;
  return `${I?`<div class="panel event"><div class="row" style="justify-content:space-between"><h3>Conference invitation</h3><span class="tag amber">Decision</span></div>
      <p>The <b>${esc(CONFS[I.c])}</b> wants ${esc(me.name)} to join ${esc(I.why)}. You'd leave the ${esc(CONFS[me.conf])}, and ${esc(T(I.weak).name)} would take your spot. A bigger league means a tougher schedule, more Quad 1 games, more prestige and better recruiting.</p>
      <div class="row"><button class="btn" data-act="joinConf">Join the ${esc(CONFS[I.c])}</button><button class="btn ghost" data-act="stayConf">Stay put</button></div></div>`:""}
    ${(O.realign||[]).length?`<div class="panel"><h3>Conference realignment</h3><div class="news">${O.realign.map(m=>`<div>${esc(m.txt)}</div>`).join("")}</div></div>`:""}`;
}
function joinConf(){const O=S.off,I=O.invite;if(!I)return;const me=T(S.user),from=me.conf;swapConf(S.user,I.weak);
  const m={tid:S.user,from,to:I.c,swap:I.weak,txt:`${me.name} leave the ${CONFS[from]} for the ${CONFS[I.c]}. ${T(I.weak).name} move to the ${CONFS[from]} in the swap.`};
  O.realign=(O.realign||[]).concat(m);S.realign=(S.realign||[]).concat({season:S.season,...m});me.pres=Math.min(5,me.pres+.25);O.invite=null;news(`You accepted the invitation. ${me.name} are joining the ${CONFS[I.c]}!`)}

// ===================== ARENA (crowd out of 15) =====================
// Crowd runs 1-15. Its effect on games is crowd/3, the same scale every team started on.
const CROWD_MAX=15;
const crowdOf=t=>t.crowd??Math.round(t.hfa*3);
function crowdInit(){for(const t of S.teams)if(t.crowd==null){t.crowd=clamp(Math.round(t.hfa*3),1,CROWD_MAX);t.hfa=t.crowd/3}}
const arenaCost=t=>4+crowdOf(t);
function expandArena(){const me=T(S.user),c=arenaCost(me);if(crowdOf(me)>=CROWD_MAX||!S.off||S.off.points<c)return;S.off.points-=c;me.crowd=crowdOf(me)+1;me.hfa=me.crowd/3;me.cap+=1500;news(`${me.arena} expanded to ${me.cap.toLocaleString("en-US")} seats. Crowd level is now ${me.crowd}/${CROWD_MAX}.`)}

// ===================== SAVE SLOTS =====================
const SLOTS=3;
const slotKey=n=>n===1?KEY:`${KEY}-s${n}`;
let pickSlot=null,slotConfirm=null;
async function loadSlots(){const out=[];for(let n=1;n<=SLOTS;n++){let s=null;try{const raw=localStorage.getItem(slotKey(n));if(raw){const j=JSON.parse(raw.startsWith("gz:")?await gunz(raw.slice(3)):raw);if(j&&j.v>=1)s=j}}catch(e){}out.push({n,s})}return out}
function slotsHTML(){
  const L=SAVED||[];if(!Array.isArray(L))return "";
  if(pickSlot==null){const e=L.find(x=>!x.s&&x.n<=2);pickSlot=e?e.n:1}
  const shown=[1,2].concat(L.some(z=>z.n===3&&z.s)?[3]:[]);if(pickSlot===3||pickSlot==null)pickSlot=(L.find(x=>x.n<=2&&!x.s)||{n:1}).n;
  return `<div class="slots">${shown.map(n=>{const x=L.find(z=>z.n===n),s=x&&x.s,t=s?s.teams[s.user]:null;return `<div class="slotc ${pickSlot===n?"on":""}" style="${t?`--c1:${t.c1}`:""}">
    <span class="eyebrow">Save slot ${n}</span>${s?`<b>${s.mp?`${esc(s.mp.name)} · `:""}${esc(t.name)}</b><span class="sub">${s.mp?(s.mp.done?"My Player · Career over":`My Player · ${seasonLabel(s.season)}`):`${seasonLabel(s.season)} · ${(s.history||[]).length} seasons coached`}</span>
      <div class="row"><button class="btn" data-act="resume" data-n="${n}">Continue</button>${n===3?'<span class="sub">Old slot: you can keep playing it, but new dynasties go in slots 1 and 2.</span>':`<button class="small-btn" data-act="slotPick" data-n="${n}">${pickSlot===n?"New dynasty goes here":"Start over here"}</button>`}<button class="small-btn" data-act="slotDel" data-n="${n}">${slotConfirm===n?"Tap again to erase":"Erase"}</button></div>`
      :`<b class="muted">Empty</b><span class="sub">Start a new save here</span><div class="row"><button class="small-btn" data-act="slotPick" data-n="${n}">${pickSlot===n?"New dynasty goes here":"Use this slot"}</button></div>`}</div>`}).join("")}</div>
    ${L.find(x=>x.n===pickSlot&&x.s)?`<p class="sec-bad" style="font-size:13.5px">Starting a new dynasty in slot ${pickSlot} will replace the ${esc(L.find(x=>x.n===pickSlot).s.teams[L.find(x=>x.n===pickSlot).s.user].name)} save.</p>`:""}`;
}

// ===================== HEAD TO HEAD (challenge codes) =====================
// A challenge code carries one coach's team and a game seed. The opponent pastes it, picks a team and plays;
// the game runs on a seeded random stream so replaying the same challenge gives the same game. The result
// code they send back carries the final, the box scores and the key plays.
const H2H_KEY="cbb-h2h";
let TITLE={mode:"menu"},H2H={tab:"create",src:"slot",slot:null,prog:null,site:"n",code:"",paste:"",incoming:null,result:null,err:"",busy:false,mySrc:"slot",mySlot:null,myProg:null};
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
function h2hStore(){try{return JSON.parse(localStorage.getItem(H2H_KEY)||"null")||{coach:"",w:0,l:0,games:[]}}catch(e){return {coach:"",w:0,l:0,games:[]}}}
function h2hSave(d){try{localStorage.setItem(H2H_KEY,JSON.stringify(d))}catch(e){}}
async function encodeCode(prefix,obj){
  const json=JSON.stringify(obj);let body;
  if(canGz)body="Z"+(await gz(json));else body="J"+btoa(unescape(encodeURIComponent(json)));
  return prefix+body.replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
async function decodeCode(code){
  code=String(code||"").replace(/\s+/g,"");const m=code.match(/^CBB-(CH|RS)-([ZJ])([A-Za-z0-9_-]+)$/);if(!m)throw new Error("That doesn't look like a CBB Dynasty code. Paste the whole thing, starting with CBB-.");
  let b=m[3].replace(/-/g,"+").replace(/_/g,"/");while(b.length%4)b+="=";
  const json=m[2]==="Z"?await gunz(b):decodeURIComponent(escape(atob(b)));
  return {kind:m[1],data:JSON.parse(json)};
}
// Team snapshots: everything the sim needs, nothing else.
function snapTeam(t,coach){
  return {v:1,coach:coach||"",n:t.name,ab:t.abbr,c1:t.c1,c2:t.c2,ar:t.arena,cap:t.cap,cr:crowdOf(t),pres:Math.round(t.pres*10)/10,conf:t.conf,
    pl:{o:t.plan.o,d:t.plan.d,tempo:t.plan.tempo,boards:t.plan.boards},
    ps:t.roster.map(p=>[p.n,p.pos,p.ht,p.ovr,p.yr,p.st,p.ar,p.no,SK.map(k=>p.at[k]||0),p.bd||[]]),
    dp:t.depth?POS.map(pos=>(t.depth[pos]||[]).map(id=>t.roster.findIndex(p=>p.id===id)).filter(i=>i>=0)):null};
}
function teamFromSnap(sn,id,pidBase){
  const t={id,name:sn.n,abbr:sn.ab,c1:sn.c1,c2:sn.c2,arena:sn.ar,cap:sn.cap,crowd:sn.cr,hfa:sn.cr/3,pres:sn.pres,conf:sn.conf,plan:{...sn.pl},roster:[]};
  sn.ps.forEach((r,i)=>{const at={};SK.forEach((k,j)=>at[k]=r[8][j]||0);t.roster.push({id:pidBase+i,n:r[0],pos:r[1],ht:r[2],ovr:r[3],yr:r[4],st:r[5],ar:r[6],no:r[7],at,bd:r[9]||[],inj:0,s:blank(),car:[],aw:[]})});
  if(sn.dp){t.depth={};POS.forEach((pos,k)=>{t.depth[pos]=(sn.dp[k]||[]).map(i=>t.roster[i]&&t.roster[i].id).filter(Boolean)})}
  return t;
}
// A fresh roster for any program, built the same way a new dynasty builds one.
function programSnap(idx,coach,seed){
  const saveS=S,saveR=rnd;if(seed!=null)rnd=mulberry32(((seed>>>0)^((idx+1)*2654435761))>>>0);S={nextPid:1,teams:[],coach:{pts:0,off:0,def:0,rec:0,dev:0,sec:0,clutch:0},fac:{},diff:1,history:[],results:[],season:2027,user:-1};
  const t=makeTeam(TEAMS0[idx],0);t.crowd=clamp(t.hfa*3,1,15);t.hfa=t.crowd/3;const sn=snapTeam(t,coach);S=saveS;rnd=saveR;return sn;
}
// The sandbox: two teams, no dynasty bonuses for either side.
let H2HS=null;
function h2hBegin(chSnap,mySnap,seed,site){
  H2HS={prevS:S,prevRnd:rnd};
  S={v:1,nextPid:100,teams:[teamFromSnap(chSnap,0,1),teamFromSnap(mySnap,1,40)],user:-1,season:2027,phase:"h2h",results:[],history:[],news:[],coach:{pts:0,off:0,def:0,rec:0,dev:0,sec:0,clutch:0},fac:{},diff:1,mo:{}};
  buildPL();RK.key=null;rnd=mulberry32(seed>>>0);
  return {h:0,a:1,neutral:site!=="h",type:"h2h",label:"Head to Head"};
}
function h2hEnd(){if(!H2HS)return;rnd=H2HS.prevRnd;S=H2HS.prevS;H2HS=null;RK.key=null;DCC=null;if(S)buildPL()}
function boxRows(g,id){return T(id).roster.filter(p=>g.box[p.id]&&g.box[p.id].min>0).sort((a,b)=>g.box[b.id].min-g.box[a.id].min).map(p=>{const b=g.box[p.id];return [p.n,p.pos,Math.round(b.min/60),b.pts,b.orb+b.drb,b.ast,b.fgm,b.fga,b.tpm,b.tpa,b.ftm,b.fta,b.stl,b.blk,b.to]})}
function h2hResult(g,ch,mine){
  const s0=g.score[0],s1=g.score[1];
  return {id:ch.id,seed:ch.seed,site:ch.site,a:{coach:ch.team.coach||"Challenger",n:ch.team.n,ab:ch.team.ab,c1:ch.team.c1,c2:ch.team.c2,s:s0,box:boxRows(g,0)},
    b:{coach:mine.coach||"Opponent",n:mine.n,ab:mine.ab,c1:mine.c1,c2:mine.c2,s:s1,box:boxRows(g,1)},ot:Math.max(0,g.half-2),
    plays:g.log.filter(l=>l.hl).map(l=>`${l.t} · ${l.txt}`).reverse().slice(-18)};
}
function recordH2H(R,mySide){
  const d=h2hStore();if(d.games.some(x=>x.id===R.id&&x.side===mySide))return;
  const me=R[mySide],op=R[mySide==="a"?"b":"a"],won=me.s>op.s;won?d.w++:d.l++;
  d.games.unshift({id:R.id,side:mySide,won,us:me.s,them:op.s,mine:me.n,opp:op.n,oppCoach:op.coach,t:Date.now()});d.games=d.games.slice(0,30);h2hSave(d);
}
function teamChoices(){
  const L=(Array.isArray(SAVED)?SAVED:[]).filter(x=>x.s);
  return L.map(x=>({n:x.n,t:x.s.teams[x.s.user],season:x.s.season}));
}
function pickedSnap(which,seed){
  const coach=h2hStore().coach,src=which==="me"?H2H.mySrc:H2H.src,slot=which==="me"?H2H.mySlot:H2H.slot,prog=which==="me"?H2H.myProg:H2H.prog;
  if(src==="slot"){const c=teamChoices().find(x=>x.n===slot)||teamChoices()[0];return c?snapTeam(c.t,coach):null}
  return prog!=null?programSnap(prog,coach,seed):null;
}
function teamPicker(which){
  const src=which==="me"?H2H.mySrc:H2H.src,slots=teamChoices(),slot=which==="me"?H2H.mySlot:H2H.slot,prog=which==="me"?H2H.myProg:H2H.prog;
  const progOpts=TEAMS0.map((r,i)=>`<option value="${i}" ${prog===i?"selected":""}>${esc(r[0])} (${r[4]} OVR · ${esc(CONFS[r[5]])})</option>`).join("");
  return `<div class="aggr"><button class="tab ${src==="slot"?"on":""}" data-act="h2hSrc" data-w="${which}" data-v="slot" ${slots.length?"":"disabled"}>My dynasty team</button><button class="tab ${src==="prog"?"on":""}" data-act="h2hSrc" data-w="${which}" data-v="prog">Any program</button></div>
    ${src==="slot"?(slots.length?`<div class="slots">${slots.map(c=>`<button class="slotc ${(slot??slots[0].n)===c.n?"on":""}" style="--c1:${c.t.c1}" data-act="h2hSlot" data-w="${which}" data-n="${c.n}"><span class="eyebrow">Slot ${c.n} · ${seasonLabel(c.season)}</span><b>${esc(c.t.name)}</b><span class="sub">${c.t.roster.length} players · best ${Math.max(...c.t.roster.map(p=>p.ovr))} OVR</span></button>`).join("")}</div>`:'<p class="muted">You have no dynasty saves yet. Pick any program instead.</p>')
      :`<select id="h2hProg-${which}" aria-label="Program"><option value="">Choose a program…</option>${progOpts}</select><p class="sub">A program brings a fresh roster, rated like the start of a new dynasty.</p>`}`;
}
function snapCard(sn,label){
  const best=sn.ps.slice().sort((a,b)=>b[3]-a[3]).slice(0,3);
  return `<div class="h2hteam" style="--c1:${sn.c1}"><span class="eyebrow">${esc(label)}</span><div class="row" style="flex-wrap:nowrap"><span class="logo" style="--b1:${sn.c1};--b2:${sn.c2};width:56px;height:56px;font-size:15px">${esc(sn.ab)}</span><div><b>${esc(sn.n)}</b><span class="sub">${sn.coach?`Coach ${esc(sn.coach)} · `:""}${esc(OSCH[sn.pl.o].name)} · ${esc(DSCH[sn.pl.d].name)}</span></div></div>
    <p class="sub">${best.map(r=>`${esc(r[0])} ${r[1]} ${r[3]}`).join(" · ")}</p></div>`;
}
function resultHTML(R,mySide){
  const box=side=>{const t=R[side];return `<div class="panel"><h3>${esc(t.n)} · ${t.s}</h3><div class="tw"><table class="tbl"><thead><tr><th>Player</th><th class="n">Min</th><th class="n">Pts</th><th class="n">Reb</th><th class="n">Ast</th><th class="n">FG</th><th class="n">3PT</th><th class="n hm">FT</th></tr></thead><tbody>${t.box.map(r=>`<tr><td>${esc(r[0])} <span class="sub">${r[1]}</span></td><td class="n">${r[2]}</td><td class="n"><b>${r[3]}</b></td><td class="n">${r[4]}</td><td class="n">${r[5]}</td><td class="n">${r[6]}-${r[7]}</td><td class="n">${r[8]}-${r[9]}</td><td class="n hm">${r[10]}-${r[11]}</td></tr>`).join("")}</tbody></table></div></div>`};
  const a=R.a,b=R.b,w=a.s>b.s?a:b,me=mySide?R[mySide]:null,won=me&&me===w;
  return `<div class="h2hfinal" style="--c1:${w.c1}"><span class="eyebrow">Head to Head · Final${R.ot?` (${R.ot>1?R.ot:""}OT)`:""}</span>
    <div class="h2hscore"><div><span class="logo" style="--b1:${a.c1};--b2:${a.c2}">${esc(a.ab)}</span><b>${a.s}</b><span>${esc(a.coach)}</span></div><span class="vs">–</span><div><span class="logo" style="--b1:${b.c1};--b2:${b.c2}">${esc(b.ab)}</span><b>${b.s}</b><span>${esc(b.coach)}</span></div></div>
    ${me?`<b class="h2hwl ${won?"w":"l"}">${won?"You win!":"You lose."}</b>`:""}<span>${esc(w.n)} win.</span></div>
    <div class="grid2">${box("a")}${box("b")}</div>
    <details class="panel"><summary>Key plays</summary><div class="log" style="max-height:none;margin-top:10px">${R.plays.map(t=>`<div class="hl">${esc(t)}</div>`).join("")}</div></details>`;
}
function renderH2H(){
  if(!teamChoices().length){H2H.src="prog";H2H.mySrc="prog"}
  const d=h2hStore(),tab=H2H.tab;
  const tabs=`<div class="aggr">${[["create","Send a challenge"],["accept","Play a challenge"],["result","Enter a result"]].map(([k,l])=>`<button class="tab ${tab===k?"on":""}" data-act="h2hTab" data-k="${k}">${l}</button>`).join("")}</div>`;
  let body="";
  if(H2H.result){
    body=`${resultHTML(H2H.result.R,H2H.result.side)}
      ${H2H.result.side==="b"?`<div class="panel" data-c="amber"><h3>Send the result back</h3><p>Text this code to ${esc(H2H.result.R.a.coach)} so they can see the final.</p><textarea id="h2hOut" class="codebox" readonly>${esc(H2H.result.code)}</textarea><div class="row"><button class="btn" data-act="h2hCopy" data-from="h2hOut">Copy result code</button><button class="btn ghost" data-act="h2hRematch">Send a rematch</button><button class="btn ghost" data-act="h2hDone">Done</button></div><p id="h2hCopyMsg" class="sub"></p></div>`
        :`<div class="row"><button class="btn" data-act="h2hRematch">Send a rematch</button><button class="btn ghost" data-act="h2hDone">Done</button></div>`}`;
  } else if(tab==="create"){
    body=H2H.code?`<div class="panel" data-c="amber"><h3>Your challenge code</h3><p>Text this to a friend. They open CBB Dynasty, tap <b>Head to Head → Play a challenge</b>, and paste it.</p>
        <textarea id="h2hOut" class="codebox" readonly>${esc(H2H.code)}</textarea><div class="row"><button class="btn" data-act="h2hCopy" data-from="h2hOut">Copy challenge code</button><button class="btn ghost" data-act="h2hNew">Make another</button></div><p id="h2hCopyMsg" class="sub"></p>
        <p class="muted" style="font-size:13px">When they've played, they'll send you a result code. Paste it under <b>Enter a result</b>.</p></div>`
      :`<div class="panel"><h3>Pick your team</h3>${teamPicker("ch")}
        <h3>Court</h3><div class="aggr"><button class="tab ${H2H.site==="n"?"on":""}" data-act="h2hSite" data-v="n">Neutral floor</button><button class="tab ${H2H.site==="h"?"on":""}" data-act="h2hSite" data-v="h">My home court</button></div>
        <div class="row"><button class="btn" data-act="h2hCreate">Create challenge code</button></div></div>`;
  } else if(tab==="accept"){
    const I=H2H.incoming;
    body=I?`<div class="h2hmatch">${snapCard(I.team,`Challenger${I.site==="h"?" · their home court":" · neutral floor"}`)}<span class="gd-at">VS</span><div class="panel"><h3>Your team</h3>${teamPicker("me")}</div></div>
        <div class="row"><button class="btn big" data-act="h2hPlay" data-live="1">Play it live</button><button class="btn ghost big" data-act="h2hPlay" data-live="0">Sim it</button><button class="btn ghost" data-act="h2hClear">Different code</button></div>
        <p class="muted" style="font-size:13px">Each challenge has one outcome, so playing it again gives the same game. No dynasty bonuses for either side: just rosters, ratings, badges and game plans.</p>`
      :`<div class="panel"><h3>Paste a challenge code</h3><textarea id="h2hIn" class="codebox" placeholder="CBB-CH-…">${esc(H2H.paste)}</textarea><div class="row"><button class="btn" data-act="h2hLoad" data-want="CH">Load challenge</button></div>${H2H.err?`<p class="sec-bad">${esc(H2H.err)}</p>`:""}</div>`;
  } else {
    body=`<div class="panel"><h3>Paste a result code</h3><p class="sub">Your opponent gets this after playing your challenge.</p><textarea id="h2hIn" class="codebox" placeholder="CBB-RS-…">${esc(H2H.paste)}</textarea><div class="row"><button class="btn" data-act="h2hLoad" data-want="RS">Show result</button></div>${H2H.err?`<p class="sec-bad">${esc(H2H.err)}</p>`:""}</div>`;
  }
  app.innerHTML=`<div class="row" style="justify-content:space-between"><button class="btn ghost" data-act="titleMode" data-m="menu">← Home</button><span class="eyebrow">Head to Head</span></div>
    <div class="h2hhead"><div><span class="eyebrow">You vs a real opponent</span><h1>Head to Head</h1></div>
      <div class="h2hrec"><label for="h2hCoach" class="sub">Your coach name</label><input id="h2hCoach" class="nm" maxlength="20" value="${esc(d.coach)}" placeholder="Coach name"><b class="num">${d.w}-${d.l}</b><span class="sub">Head-to-head record</span></div></div>
    ${H2H.result?"":tabs}${body}
    ${!H2H.result&&d.games.length?`<div class="panel"><h3>Recent head-to-head games</h3><div class="tw"><table class="tbl"><tbody>${d.games.slice(0,10).map(x=>`<tr><td><span class="wl ${x.won?"w":"l"}">${x.won?"W":"L"} ${x.us}-${x.them}</span></td><td>${esc(x.mine)} vs ${esc(x.opp)}</td><td class="sub">${esc(x.oppCoach||"")}</td></tr>`).join("")}</tbody></table></div></div>`:""}`;
}
async function h2hCreate(){
  const sn=pickedSnap("ch");if(!sn){H2H.err="Pick a team first.";render();return}
  const ch={v:1,id:Math.random().toString(36).slice(2,10),seed:(Math.random()*4294967296)>>>0,site:H2H.site,team:sn};
  H2H.code=await encodeCode("CBB-CH-",ch);H2H.last=ch;render();
}
async function h2hLoad(want){
  const el=document.getElementById("h2hIn"),txt=el?el.value:H2H.paste;H2H.paste=txt;H2H.err="";
  try{const r=await decodeCode(txt);
    if(r.kind!==want){H2H.err=want==="CH"?"That's a result code. Paste it under Enter a result.":"That's a challenge code. Paste it under Play a challenge.";render();return}
    if(r.kind==="CH"){H2H.incoming=r.data;if(!H2H.mySrc||(H2H.mySrc==="slot"&&!teamChoices().length))H2H.mySrc="prog"}
    else{H2H.result={R:r.data,side:"a"};recordH2H(r.data,"a")}
    H2H.paste="";
  }catch(e){H2H.err=e&&e.message&&e.message.startsWith("That")?e.message:"That code didn't work. Make sure you copied the whole thing."}
  render();
}
function h2hPlay(live){
  const I=H2H.incoming;if(!I)return;const mine=pickedSnap("me",I.seed);if(!mine){H2H.err="Pick your team first.";render();return}
  H2H.mine=mine;const gm=h2hBegin(I.team,mine,I.seed,I.site);
  if(live){startWatch(gm,"h2h");return}
  const g=newGame(gm,true);let n=0;while(!g.over&&n++<3000)step(g);h2hFinish(g);
}
async function h2hFinish(g){
  const I=H2H.incoming,R=h2hResult(g,I,H2H.mine);h2hEnd();
  recordH2H(R,"b");H2H.result={R,side:"b",code:await encodeCode("CBB-RS-",R)};H2H.incoming=null;render();scrollTo(0,0);
}
function copyCode(id){
  const el=document.getElementById(id),msg=document.getElementById("h2hCopyMsg");if(!el)return;
  const ok=()=>{if(msg)msg.textContent="Copied. Paste it into a text to your friend."},fail=()=>{el.focus();el.select();if(msg)msg.textContent="Selected. Tap and hold to copy."};
  try{navigator.clipboard.writeText(el.value).then(ok,fail)}catch(e){fail()}
}

// ===================== LIVE FLOOR: ten players on the court =====================
// Cosmetic only: positions come from the possession state, never from the game's random stream.
const OSPOT=[[250,0],[190,-170],[190,170],[40,215],[60,-70]]; // PG top, SG wing, SF wing, PF corner, C block (court units from the rim)
function basketFor(g,id){const right=(id===g.home)===(g.half%2===1);return {x:right?887.5:52.5,dir:right?-1:1}}
function floorUpdate(W){
  const g=W.g,F=W.fl||(W.fl={cur:{},tg:{},ball:null,ns:0});
  const shot=g.shots.length>F.ns?g.shots[g.shots.length-1]:null;F.ns=g.shots.length;
  const att=shot?shot[3]:g.poss,def=opp(g,att),B=basketFor(g,att),jit=()=>(Math.random()-.5)*36;
  const put=(id,isO)=>(g.lu[id]||[]).forEach((p,i)=>{const s=OSPOT[i]||OSPOT[0],ox=B.x+B.dir*s[0],oy=250+s[1];
    F.tg[p.id]=isO?[ox+jit(),oy+jit()]:[ox+(B.x-ox)*.28+jit()*.6,oy+(250-oy)*.28+jit()*.6];if(!F.cur[p.id])F.cur[p.id]=[470+(Math.random()-.5)*80,250+(Math.random()-.5)*160]});
  put(att,true);put(def,false);
  for(const k in F.cur)if(!F.tg[k])delete F.cur[k];
  const onFloor=new Set([...(g.lu[g.home]||[]),...(g.lu[g.away]||[])].map(p=>p.id));for(const k in F.tg)if(!onFloor.has(+k))delete F.tg[k];
  if(shot&&g.lsh&&F.tg[g.lsh]){F.tg[g.lsh]=[shot[0],shot[1]];F.ball={from:[shot[0],shot[1]],to:[B.x,250],t0:performance.now(),dur:650,made:!!shot[2]}}
  else{const pg=(g.lu[g.poss]||[])[0];F.ball={hold:pg?pg.id:null}}
  F.att=att;
}
let floorRAF=null;
function floorLoop(){
  floorRAF=null;const W=WATCH;if(!W)return;const c=app.querySelector(".court-fl");
  if(c&&W.fl){const ctx=c.getContext("2d"),r=c.getBoundingClientRect(),d=Math.min(2,devicePixelRatio||1);
    if(c.width!==Math.round(r.width*d)){c.width=Math.round(r.width*d);c.height=Math.round(r.height*d)}
    const sx=c.width/940,sy=c.height/500,F=W.fl,g=W.g,big=clamp(520/Math.max(1,r.width),1,1.75);ctx.clearRect(0,0,c.width,c.height);
    const all=[...(g.lu[g.away]||[]).map(p=>[p,g.away]),...(g.lu[g.home]||[]).map(p=>[p,g.home])];
    for(const [p,id] of all){const cur=F.cur[p.id],tg0=F.tg[p.id];if(!cur||!tg0)continue;const tg=typeof motionTarget==="function"?motionTarget(W,p,id,tg0):tg0;cur[0]+=(tg[0]-cur[0])*.12;cur[1]+=(tg[1]-cur[1])*.12;
      const t=T(id),hm=id===g.home,x=cur[0]*sx,y=cur[1]*sy,rr=15*sx*big;ctx.beginPath();ctx.arc(x,y,rr,0,6.28);ctx.fillStyle=hm?t.c1:"#f4f6fb";ctx.shadowColor=id===F.att?"rgba(110,210,255,.9)":"rgba(0,0,0,.6)";ctx.shadowBlur=(id===F.att?14:6)*sx;ctx.fill();
      ctx.shadowBlur=0;ctx.lineWidth=2.5*sx;ctx.strokeStyle=hm?t.c2:t.c1;ctx.stroke();if(p.mp){ctx.beginPath();ctx.arc(x,y,rr+5*sx,0,6.28);ctx.lineWidth=3*sx;ctx.strokeStyle="#ffc350";ctx.stroke()}ctx.fillStyle=hm?t.c2:t.c1;ctx.font=`700 ${13*sx*big}px Chakra Petch, Barlow Condensed, sans-serif`;ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillText(String(p.no),x,y+.5*sx)}
    const b=F.ball;let bx=null,by=null,bz=0;
    if(b&&b.from){const k=Math.min(1,(performance.now()-b.t0)/b.dur);bx=b.from[0]+(b.to[0]-b.from[0])*k;by=b.from[1]+(b.to[1]-b.from[1])*k;bz=Math.sin(k*Math.PI)*60;if(k>=1&&!b.made){bx+=(Math.random()-.5)*20}}
    else if(b&&b.hold&&F.cur[b.hold]){const q=holdPos(W,b);bx=q[0];by=q[1]}
    if(bx!=null){const r2=(8+bz*.06)*sx;ctx.beginPath();ctx.arc(bx*sx,(by-bz)*sy,r2,0,6.28);ctx.fillStyle="#ff8a2a";ctx.shadowColor="rgba(255,150,60,.9)";ctx.shadowBlur=14*sx;ctx.fill();ctx.shadowBlur=0;ctx.strokeStyle="#3a1405";ctx.lineWidth=1.5*sx;ctx.stroke()}
    fxDraw(ctx,W,sx,sy);
  }
  if(WATCH&&!matchMedia("(prefers-reduced-motion: reduce)").matches)floorRAF=requestAnimationFrame(floorLoop);
}
function floorKick(){if(!floorRAF&&typeof requestAnimationFrame==="function")floorRAF=requestAnimationFrame(floorLoop)}

// ===================== LIVE WIN-PROBABILITY CHART =====================
function wpNote(W){const g=W.g,el=g.half<=2?(g.half-1)*1200+1200-g.clock:2400+(g.half-3)*300+300-g.clock;(W.wph||(W.wph=[[0,1/(1+Math.exp(-1.7*W.exp/11.6))]])).push([el,liveWP(W)])}
function wpChart(W){
  const P=W.wph||[];if(P.length<2)return "";const g=W.g,h=T(g.home),a=T(g.away),end=Math.max(2400,P[P.length-1][0]),Wd=600,Hd=90;
  const pts=P.map(([t,p])=>`${(t/end*Wd).toFixed(1)},${((1-p)*Hd).toFixed(1)}`).join(" ");
  return `<div class="wpc"><div class="wpc-l"><span style="color:${h.c1==="#000000"||h.c1==="#111111"?"#cfd8ee":h.c1}">${esc(h.abbr)}</span><span style="color:${a.c1==="#000000"||a.c1==="#111111"?"#cfd8ee":a.c1}">${esc(a.abbr)}</span></div>
    <svg viewBox="0 0 ${Wd} ${Hd}" preserveAspectRatio="none" role="img" aria-label="Win probability over the game"><defs><linearGradient id="wpg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6ed2ff" stop-opacity=".35"/><stop offset=".5" stop-color="#6ed2ff" stop-opacity="0"/><stop offset="1" stop-color="#ffc350" stop-opacity=".35"/></linearGradient></defs>
    <line x1="0" y1="${Hd/2}" x2="${Wd}" y2="${Hd/2}" stroke="rgba(255,255,255,.18)" stroke-dasharray="4 4"/><line x1="${1200/end*Wd}" y1="0" x2="${1200/end*Wd}" y2="${Hd}" stroke="rgba(255,255,255,.12)"/><line x1="${2400/end*Wd}" y1="0" x2="${2400/end*Wd}" y2="${Hd}" stroke="rgba(255,255,255,.12)"/>
    <polygon points="0,${Hd/2} ${pts} ${(P[P.length-1][0]/end*Wd).toFixed(1)},${Hd/2}" fill="url(#wpg)"/><polyline points="${pts}" fill="none" stroke="#e8f3ff" stroke-width="2.2" vector-effect="non-scaling-stroke"/></svg></div>`;
}

// ===================== STUDENT SECTION =====================
const SS_TRAD={paper:["Paper storm","Confetti storm on the opening tip. Your home opener gets a bigger crowd boost."],distract:["Free-throw distraction","Swim-noodle chaos behind the hoop. Visitors shoot 2% worse at the line in your gym."],
  campout:["Camp-out","Students sleep outside for big games. Extra boost at home against ranked teams and rivals."],rollcall:["Roll call","Every starter gets a chant. Energy grows faster with every home win."],
  silent:["Silent till first basket","Dead quiet until you score, then the place erupts. Momentum swings harder at home."]};
// Seven more traditions (added later). Each one changes something in your home games.
Object.assign(SS_TRAD,{
  news:["Newspaper intros","Students hold up newspapers and 'read' during the visitors' introductions. Visitors start cold for the first four minutes."],
  stomp:["Final-four-minutes stomp","The whole section stomps the bleachers late. Your team gets a boost in the last four minutes at home."],
  bigheads:["Big heads","Giant cardboard heads behind the basket. Visitors shoot worse from three in your gym."],
  heckle:["Personal hecklers","The section studies the other team's best player all week. He shoots noticeably worse in your building."],
  paint:["Body paint crew","Shirtless, painted, never sitting down. Energy builds faster and home losses barely dent it."],
  road:["Road trip crew","Buses of students follow you everywhere. Your team plays better on the road and at neutral sites."],
  recruit:["Recruit row","They chant recruits' names on visits. Every prospect is a little more interested in you."]});
const SS_MAX=4;
// In-game edges from the newer traditions (home games only).
function ssLive(g,o,sh,type){
  const T_=g.ssT;if(!T_)return 0;let e=0;
  if(o===g.away){if(T_.includes("news")&&g.half===1&&g.clock>=960)e-=.02;if(T_.includes("bigheads")&&type==="three")e-=.015;if(T_.includes("heckle")&&sh&&sh.id===g.heckId)e-=.025}
  else if(T_.includes("stomp")&&g.half>=2&&g.clock<=240)e+=.01;
  return e;
}
const THEMES=[["white","White Out"],["black","Blackout"],["pajama","Pajama Jam"],["hawaii","Hawaiian Night"],["hero","Superhero Night"],["retro","Throwback Night"]];
const THEME_MAX=4;
function ss(){const t=T(S.user);if(!S.ss||S.ss.team!==S.user)S.ss={team:S.user,name:`The ${t.name.split(" ").pop()} Zoo`,energy:55,trad:[],theme:{},used:0,season:S.season};if(S.ss.season!==S.season){S.ss.season=S.season;S.ss.used=0;S.ss.theme={};S.ss.energy=Math.round(S.ss.energy*.6+55*.4)}return S.ss}
const ssHas=k=>S&&S.ss&&S.ss.team===S.user&&S.ss.trad.includes(k);
const ssLabel=e=>e>=85?"Unhinged":e>=70?"Rowdy":e>=55?"Loud":e>=40?"Lukewarm":"Half empty";
// Extra home edge from the students, added in newGame for your home games.
function ssEdge(gm){
  if(!S||S.phase==="h2h"||gm.neutral||gm.h!==S.user)return 0;const X=ss(),k=gameKey(gm);
  let e=(X.energy-50)*.00005+(X.theme[k]?.002:0);
  if(ssHas("campout")&&(rankOf(gm.a)<=25||rivalryOf(gm.h,gm.a)))e+=.002;
  if(ssHas("paper")&&!S.results.some(r=>r.h===S.user&&r.type==="reg"))e+=.002;
  return e;
}
function ssAfter(gm){
  if(!S||gm.h!==S.user||gm.neutral)return;const X=ss(),won=gm.winner===S.user;
  X.energy=clamp(X.energy+(won?3+(ssHas("rollcall")?1:0):ssHas("paint")?-1:-2)+(ssHas("paint")?1:0)+(X.theme[gameKey(gm)]?2:0)+(won&&rivalryOf(gm.h,gm.a)?3:0),5,100);
}
function themePicker(gm){
  if(!gm||gm.h!==S.user||gm.neutral)return "";const X=ss(),k=gameKey(gm),cur=X.theme[k],left=themeMax()-X.used;
  return `<div class="gd-uni"><span>Theme night</span>${cur?`<span class="uchip on">${esc(THEMES.find(x=>x[0]===cur)[1])}</span>`:left>0?THEMES.map(([id,n])=>`<button class="uchip" data-act="themeNight" data-k="${id}">${esc(n)}</button>`).join(""):'<span style="opacity:.75">None left this season</span>'}${!cur&&left>0?`<span style="opacity:.75">· ${left} left</span>`:""}</div>`;
}
function setTheme(k){const gm=userGame();if(!gm||gm.h!==S.user)return;const X=ss(),key=gameKey(gm);if(X.theme[key]||X.used>=themeMax())return;X.theme[key]=k;X.used++;
  post({h:`@${T(S.user).abbr}Students`,n:X.name,txt:`${THEMES.find(x=>x[0]===k)[1].toUpperCase()} tonight. Get there early. 📣`,tag:"Students"})}

// ===================== YOUR ARENA =====================
function arenaSVG(t){
  const cr=crowdOf(t),tiers=1+Math.floor((cr-1)/4),upper=cr>=10,jumbo=cr>=6,ribbon=cr>=13,R=mulberry32(t.id*7919+cr);
  const H=(S.history||[]).filter(h=>h.team===t.id),ban=[];
  H.slice().reverse().forEach(h=>{if(h.champ===h.team)ban.push(["NATIONAL","CHAMPIONS",h.season,"#ffd34d","#2a1c00"]);else if(/Final Four|National Championship/.test(h.result||""))ban.push(["FINAL","FOUR",h.season,"#d7dde8","#0b1020"]);
    if(h.pt&&/Champions/.test(h.pt))ban.push([h.pt.split(" ")[0],"CHAMPIONS",h.season,t.c1,t.c2]);if(h.confChamp)ban.push([CONFS[t.conf].toUpperCase().slice(0,10),"CHAMPS",h.season,t.c1,t.c2]);else if(h.regChamp)ban.push(["REG. SEASON","CHAMPS",h.season,t.c1,t.c2]);});
  (S.retired||[]).filter(r=>r.team===t.id).forEach(r=>ban.unshift(["NO. "+r.no,r.n.split(" ").pop().toUpperCase(),r.season,t.c2,t.c1]));
  const bans=ban.slice(0,12),bw=52,gap=10,startX=450-(bans.length*(bw+gap)-gap)/2;
  const X=S.ss&&S.ss.team===t.id?S.ss:null,fill=clamp(.55+t.pres*.07+(X?(X.energy-50)/200:0),.35,1);
  let rows="",fans="";
  const band=(y0,y1,w0,w1,col)=>`<path d="M${450-w0/2} ${y0} L${450+w0/2} ${y0} L${450+w1/2} ${y1} L${450-w1/2} ${y1} Z" fill="${col}"/>`;
  const tierTop=upper?190:150,floorY=340;
  for(let i=0;i<tiers;i++){const y0=floorY-20-(i+1)*((floorY-20-tierTop)/tiers),y1=floorY-20-i*((floorY-20-tierTop)/tiers),w0=880-i*20,w1=900-i*10;
    rows+=band(y0,y1,w0,w1,`color-mix(in srgb,${t.c1} ${60-i*8}%,#0a0f22)`);
    for(let k=0;k<70;k++){if(R()>fill)continue;const yy=y0+R()*(y1-y0),ww=w0+(w1-w0)*((yy-y0)/(y1-y0)),xx=450-ww/2+R()*ww,student=i===0&&xx<300;
      fans+=`<circle cx="${xx.toFixed(1)}" cy="${yy.toFixed(1)}" r="2.6" fill="${student?(X&&Object.values(X.theme).includes("black")?"#111":"#fff"):R()<.5?t.c1:R()<.5?t.c2:"#e9edf7"}" opacity=".9"/>`}}
  const upperBand=upper?`${band(96,150,820,860,`color-mix(in srgb,${t.c1} 30%,#070b18)`)}${[...Array(60)].map(()=>R()<fill?`<circle cx="${(450-410+R()*820).toFixed(1)}" cy="${(100+R()*46).toFixed(1)}" r="2.2" fill="${R()<.5?t.c1:"#dfe5f2"}" opacity=".8"/>`:"").join("")}`:"";
  return `<svg class="arena" viewBox="0 0 900 460" role="img" aria-label="${esc(t.arena)}: crowd level ${cr} of 15">
    <defs><linearGradient id="arbg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#03050d"/><stop offset="1" stop-color="#0c1430"/></linearGradient>
    <radialGradient id="arlt" cx=".5" cy="0" r=".8"><stop offset="0" stop-color="rgba(200,225,255,.22)"/><stop offset="1" stop-color="rgba(200,225,255,0)"/></radialGradient></defs>
    <rect width="900" height="460" fill="url(#arbg)"/><rect width="900" height="460" fill="url(#arlt)"/>
    <line x1="20" y1="34" x2="880" y2="34" stroke="#2a3558" stroke-width="5"/>${[...Array(9)].map((_,i)=>`<line x1="${60+i*100}" y1="34" x2="${30+i*105}" y2="0" stroke="#1d2645" stroke-width="3"/>`).join("")}
    ${upperBand}${ribbon?`<rect x="40" y="${upper?152:142}" width="820" height="7" rx="3" fill="#6ed2ff" opacity=".85"/><text x="450" y="${upper?158.5:148.5}" text-anchor="middle" font-family="Chakra Petch, sans-serif" font-size="6.5" fill="#04101f" letter-spacing="3">${esc(t.name.toUpperCase())} · ${esc(t.abbr)} · ${esc(t.name.toUpperCase())}</text>`:""}
    ${rows}${fans}
    <path d="M70 ${floorY-20} L830 ${floorY-20} L900 460 L0 460 Z" fill="#d9a868"/><path d="M70 ${floorY-20} L830 ${floorY-20} L900 460 L0 460 Z" fill="none" stroke="#fff" stroke-width="2.5"/>
    <line x1="450" y1="${floorY-20}" x2="450" y2="460" stroke="#fff" stroke-width="2"/><ellipse cx="450" cy="${(floorY-20+460)/2}" rx="62" ry="22" fill="${t.c1}" stroke="#fff" stroke-width="2"/>
    <text x="450" y="${(floorY-20+460)/2+6}" text-anchor="middle" font-family="Chakra Petch, sans-serif" font-weight="700" font-size="18" fill="${t.c2}">${esc(t.abbr)}</text>
    <path d="M70 ${floorY-20} L160 ${floorY-20} L120 460 L0 460 Z" fill="${t.c1}" opacity=".85"/><path d="M740 ${floorY-20} L830 ${floorY-20} L900 460 L780 460 Z" fill="${t.c1}" opacity=".85"/>
    ${bans.map((b,i)=>{const x=startX+i*(bw+gap);return `<g><path d="M${x} 36 h${bw} v70 l-${bw/2} 12 l-${bw/2} -12 z" fill="${b[3]}" stroke="rgba(255,255,255,.35)"/><text x="${x+bw/2}" y="56" text-anchor="middle" font-family="Chakra Petch, sans-serif" font-weight="700" font-size="7.5" fill="${b[4]}">${esc(b[0])}</text><text x="${x+bw/2}" y="67" text-anchor="middle" font-family="Chakra Petch, sans-serif" font-weight="700" font-size="7.5" fill="${b[4]}">${esc(b[1])}</text><text x="${x+bw/2}" y="90" text-anchor="middle" font-family="Graduate, serif" font-size="13" fill="${b[4]}">${b[2]}</text></g>`}).join("")}
    ${jumbo?`<g><line x1="450" y1="34" x2="450" y2="${bans.length?122:60}" stroke="#2a3558" stroke-width="3"/><rect x="${450-70}" y="${bans.length?122:60}" width="140" height="58" rx="6" fill="#05070f" stroke="#6ed2ff" stroke-width="1.5"/><rect x="${450-62}" y="${bans.length?128:66}" width="124" height="38" rx="3" fill="${t.c1}"/><text x="450" y="${bans.length?153:91}" text-anchor="middle" font-family="Chakra Petch, sans-serif" font-weight="700" font-size="17" fill="${t.c2}">${esc(t.abbr)}</text><rect x="${450-62}" y="${bans.length?169:107}" width="124" height="6" fill="#ffc350" opacity=".85"/></g>`:""}
  </svg>`;
}
function tabArena(){
  const t=T(S.user),cr=crowdOf(t),X=ss(),next=[[6,"Jumbotron"],[10,"Upper deck"],[13,"LED ribbon board"],[15,"Max crowd"]].find(x=>cr<x[0]);
  return `<div class="panel" data-c="amber"><div class="row" style="justify-content:space-between"><h3>${esc(t.arena)}</h3><span class="tag amber">Crowd ${cr}/15</span></div>${arenaSVG(t)}
    <div class="statgrid"><div><span class="big">${t.cap.toLocaleString("en-US")}</span><span>Seats</span></div><div><span class="big">${cr}/15</span><span>Crowd level</span></div><div><span class="big">${f1(HFA_PTS(t.hfa))}</span><span>Home-court points</span></div><div><span class="big">${(S.history||[]).filter(h=>h.team===t.id&&(h.champ===h.team||h.confChamp||h.regChamp||/Final Four/.test(h.result||""))).length}</span><span>Banners</span></div></div>
    <p class="muted" style="font-size:13px">${next?`Next upgrade milestone: ${next[1]} at crowd ${next[0]}. `:""}Expand the arena in the offseason on the Coach & facilities step. Banners go up for national titles, Final Fours and conference titles.</p></div>
  <div class="panel" data-c="blue"><div class="row" style="justify-content:space-between"><h3>Student section</h3><span class="tag">${ssLabel(X.energy)} · ${X.energy}</span></div>
    <div class="row"><label for="ssName" class="sub">Name</label><input id="ssName" class="nm" maxlength="28" value="${esc(X.name)}" style="width:min(100%,260px)"></div>
    <div class="lr-bar"><i style="width:${X.energy}%;background:linear-gradient(90deg,#6ed2ff,#ffc350)"></i></div>
    <p class="muted" style="font-size:13px">Energy rises with home wins and theme nights, and drops with home losses. It's worth up to about 1.5 points a game at home. Pick theme nights on the game card (${themeMax()} per season, ${themeMax()-X.used} left).</p>
    <h3>Traditions · pick up to ${SS_MAX} <span class="sub">(${X.trad.length}/${SS_MAX})</span></h3><div class="schemes">${Object.entries(SS_TRAD).map(([k,[n,d]])=>`<button class="scheme ${X.trad.includes(k)?"on":""}" data-act="ssTrad" data-k="${k}" aria-pressed="${X.trad.includes(k)}"><b>${esc(n)}</b><small>${esc(d)}</small></button>`).join("")}</div></div>`;
}

// ===================== RIVAL COACHES =====================
const CPERS={old:["Old-School","Thirty years on the bench and still yells about box-outs."],hot:["Hothead","Rides the refs, takes every loss personally."],rec:["Super Recruiter","Lives on planes. Will flip your commits."],show:["Showman","Talks to the cameras more than his players."],tac:["Tactician","Out-schemes you in March. Never smiles."]};
const CQ={old:["We'll see who's still standing in March.","Fundamentals win. Flash fades.","Tell their kids to bring a lunch pail."],hot:["They got lucky last time. Not again.","I don't respect that program. Write it down.","Their coach can't coach. There, I said it."],
  rec:["Half their roster wanted to come here.","Ask their recruits who called them first.","We'll see where the next five-star lands."],show:["Bring the cameras. We're putting on a show.","Our fans are louder, our team is better.","I already picked out my outfit for the postgame."],tac:["We have a plan for everything they do.","Their offense is predictable. We'll take it away.","Film doesn't lie."]};
// AI coaches only ever get the AI personalities. User-only styles (like Kiffen) can never land on them.
const USER_ONLY=new Set(["kiff"]);
function coachOf(t){if(!t.cn){t.cn=`${genName()}`;t.cp=null}if(!t.cp||!CPERS[t.cp]||USER_ONLY.has(t.cp))t.cp=pick(Object.keys(CPERS).filter(k=>!USER_ONLY.has(k)));return {n:t.cn,p:t.cp}}
function rivalCoaches(){
  if(S.rc&&S.rc.season===S.season&&S.rc.u===S.user)return S.rc.ids;
  const me=T(S.user),ids=new Set();for(const [x,y] of RIVALS){if(x===me.abbr&&idOf(y)>=0)ids.add(idOf(y));if(y===me.abbr&&idOf(x)>=0)ids.add(idOf(x))}
  S.teams.filter(t=>t.conf===me.conf&&t.id!==S.user).sort((a,b)=>b.pres-a.pres).slice(0,3).forEach(t=>{if(ids.size<3)ids.add(t.id)});
  const list=[...ids].slice(0,3);list.forEach(id=>coachOf(T(id)));S.rc={season:S.season,u:S.user,ids:list};return list;
}
const isRivalCoach=id=>S&&S.phase!=="h2h"&&rivalCoaches().includes(id);
function crec(t){S.crec=S.crec||{};const c=coachOf(t),k=c.n;return S.crec[k]||(S.crec[k]={w:0,l:0,team:t.id})}
// ===================== COURTSIDE FEED =====================
const FANS=["@HoopsHeadHank","@BracketBrianna","@CourtsideCass","@MidMajorMike","@BuzzerBeaterBeth","@TheBubbleBoy","@NETrankNerd","@ZoneDefenseZoe","@SixthManSam","@OneAndDoneDev"];
const ANALYSTS=[["@MarcusValeHoops","Marcus Vale"],["@DanaPriceOnHoops","Dana Price"],["@TheBracketDoc","The Bracket Doc"]];
function post(p){S.feed=S.feed||[];const lk=p.likes??Math.round(40+Math.random()*Math.random()*9000);S.fid=(S.fid||0)+1;if(typeof growFollowers==="function"&&S.user!=null&&S.phase!=="h2h")growFollowers({...p,likes:lk});S.feed.unshift({id:S.fid,...p,likes:lk,rt:Math.round(lk*(.03+Math.random()*.08)),k:dayKey(),season:S.season});if(S.feed.length>90)S.feed.length=90}
// Rival coaches chase your best targets: lower odds, and a post if they flip one.
function rivalTarget(c){
  if(c.st>=4&&S&&S.phase!=="h2h"&&Math.random()<.35){const ids=rivalCoaches();if(ids.length){const t=T(pick(ids)),k=coachOf(t);c.rv=k.n;c.rvt=t.id;c.chance=Math.max(.03,Math.round((c.chance-.12)*100)/100)}}
  return c;
}
function feedSigning(r){const me=T(S.user);post({h:pick(ANALYSTS)[0],n:"",v:true,txt:r<=10?`${me.name} just signed a top-${r<=5?5:10} class. No. ${r} nationally. That's a statement.`:`${me.name} lands the No. ${r} recruiting class.`,tag:"Recruiting"});
  const top=S.classRank&&S.classRank.list[0];if(top&&top.tid!==S.user)post({h:pick(FANS),n:"",txt:`${T(top.tid).name} with the No. 1 class AGAIN?? Rigged 🙄`})}
function feedWire(tag,text){if(!S||S.phase==="h2h")return;
  if(tag==="Upset")post({h:pick(FANS),n:"",txt:`${text} ${S.phase==="ncaa"?"BRACKETS ARE BUSTED 🫠":pick(["Chaos. 🫠","College basketball, baby 🍿","Somebody check on their fans 💀"])}`,tag:"Upset",rep:wireReplies("Upset"),likes:Math.round(2000+Math.random()*30000)});
  else if(tag==="Buzzer-beater"||tag==="Court storm"||tag==="Brawl")post({h:SPORTS[tag==="Buzzer-beater"?"bucket":"hype"][0],n:SPORTS[tag==="Buzzer-beater"?"bucket":"hype"][1],v:true,txt:`${tag==="Buzzer-beater"?"😱 ":tag==="Brawl"?"😳 ":"🏃 "}${text}`,tag,rep:wireReplies(tag),likes:Math.round(5000+Math.random()*60000)});
  else if(tag==="GameDay")post({h:"@CollegeGameDayHoops",n:"College GameDay",v:true,txt:text});
  else if(Math.random()<.25)post({h:pick(ANALYSTS)[0],n:"",v:true,txt:text})}

const fmtK=n=>n>=1e6?(n/1e6).toFixed(1).replace(/\.0$/,"")+"M":n>=1e4?Math.round(n/1e3)+"K":n.toLocaleString("en-US");

// ===================== HAUNTED ARENAS =====================
// Old gyms with a ghost story. Visitors shoot a little worse there late in close games.
const HAUNT={"Allen Fieldhouse":["Dr. Naismith","The inventor of the game still walks the rafters. Visitors swear the rims shrink in crunch time."],
  "Cameron Indoor Stadium":["The Cameron Shadow","A figure in a 1940s letter jacket is seen in the top row of the student section during close games."],
  "Hinkle Fieldhouse":["The Hoosier Ghost","Some say a 1950s small-town shooter still takes free throws here after midnight."],
  "The Palestra":["The Cathedral Spirits","A century of Big 5 wars. The old wooden bleachers creak with nobody in them."],
  "Williams Arena":["The Barn Ghost","On the raised floor, visitors hear footsteps right behind them when nobody is there."],
  "Gallagher-Iba Arena":["Mr. Iba","The old coach's whistle echoes during timeouts. Opponents can't hear their own huddle."],
  "Rupp Arena":["The Baron","Adolph Rupp's ghost is said to stare down visiting point guards in the final minutes."],
  "Mackey Arena":["The Mackey Rumble","The building shakes even when the crowd is quiet. Nobody knows why."],
  "Hilton Coliseum":["Hilton Magic","Something strange happens here late in games. Ask any team that blew a lead in Ames."],
  "Cassell Coliseum":["The Cassell Cold Spot","A freezing draft hits the visitors' bench every second half."]};
const haunted=t=>HAUNT[t.arena]||null;
function ghostAfter(gm){
  if(!S||S.phase==="h2h"||gm.neutral)return;const h=T(gm.h),H=haunted(h);if(!H)return;
  if(gm.bz&&gm.bz.tid===gm.h){wire("Ghost",`${h.arena} strikes again: ${T(gm.h).name} win at the buzzer. Locals blame ${H[0]}.`);post({h:"@ParanormalHoops",n:"Paranormal Hoops",txt:`That shot at ${h.arena} was NOT normal. ${H[0]} is real. 👻`,tag:"Ghost"})}
  if(gm.a===S.user&&gm.winner===gm.h){const C=csNow();C.ghostL++}
}

// ===================== TECHNICALS, EJECTIONS & BRAWLS =====================
function heatOf(gm){if(S.phase==="h2h")return .25;const fo=gm.h===S.user?gm.a:gm.a===S.user?gm.h:null,fb=fo!=null&&isRivalCoach(fo)?beefOf(T(fo))/100:0;if(fb)return heatOfBase(gm)+fb;return heatOfBase(gm)}
function heatOfBase(gm){if(gm.neutral&&gm.type==="ncaa")return .4;let h=rivalryOf(gm.h,gm.a)?1:0;
  if(S&&S.phase!=="h2h"&&(isRivalCoach(gm.h)||isRivalCoach(gm.a)))h+=.6;if(rankOf(gm.h)<=25&&rankOf(gm.a)<=25)h+=.4;if(gm.type==="ct"||gm.type==="ncaa")h+=.2;return h||.25}
function techFTs(g,shTeam,why){const p=g.lu[shTeam].slice().sort((a,b)=>ftPct(g,b,shTeam)-ftPct(g,a,shTeam))[0];if(!p)return;const r=freeThrows(g,shTeam,opp(g,shTeam),p,2);say(g,`${why} ${p.n} makes ${r.made} of 2.`,true)}
function heatCheck(g){
  const ht=g.heat||0,trail=g.score[g.home]<g.score[g.away]?g.home:g.away;
  if(rnd()>=.0022*ht*(1+Math.abs(g.mom||0)*1.5)*(isDem("players")&&(g.home===S.user||g.away===S.user)?1.25:1))return;
  const id=rnd()<.62?trail:opp(g,trail),other=opp(g,id);
  if(rnd()<.25){ // the coach loses it
    const rc=S.phase!=="h2h"&&isRivalCoach(id)?coachOf(T(id)):null,me=id===S.user&&S.phase!=="h2h";
    g.ctech=g.ctech||{};g.ctech[id]=(g.ctech[id]||0)+1;
    techFTs(g,other,`TECHNICAL on the ${T(id).abbr} bench${rc?` · Coach ${rc.n} is livid`:me?" · that's on you, coach":""}.`);
    if(me)kiffTech(g);
    if(g.ctech[id]>=2){say(g,`${rc?`Coach ${rc.n}`:`The ${T(id).abbr} coach`} is EJECTED!`,true);g.ej=(g.ej||[]).concat([{coach:true,tid:id}]);if(me)coachEject(g)}
    return;}
  if(!demTechOK(id))return;
  const p=pick(g.lu[id]);if(!p)return;g.tech=g.tech||{};g.tech[p.id]=(g.tech[p.id]||0)+1;add(g,p,"pf");g.pf[p.id]=(g.pf[p.id]||0)+1;
  techFTs(g,other,`TECHNICAL on ${p.n} (${T(id).abbr}) for ${pick(["taunting","hanging on the rim","jawing at the ref","a shove after the whistle","slamming the ball"])}.`);
  if(g.tech[p.id]>=2){g.pf[p.id]=Math.max(5,g.pf[p.id]);g.stint[id]=0;say(g,`${p.n} gets his second technical and is EJECTED!`,true);g.ej=(g.ej||[]).concat([{pid:p.id,tid:id}])}
  // Rarely, it all boils over.
  if(!g.brawl&&ht>=1&&rnd()<.06){
    const a=pick(g.lu[g.home]),b=pick(g.lu[g.away]);if(!a||!b)return;g.brawl=true;
    for(const [x,tid] of [[a,g.home],[b,g.away]]){g.pf[x.id]=Math.max(5,g.pf[x.id]||0);g.stint[tid]=0;g.ej=(g.ej||[]).concat([{pid:x.id,tid,brawl:true}])}
    say(g,`BENCHES CLEAR! ${a.n} and ${b.n} are tossed after a scuffle. Officials are reviewing the tape.`,true);
  }
}
// After the final: suspensions and the commissioner's phone call.
function techAfter(gm,ej){
  if(!S||S.phase==="h2h"||!ej||!ej.length)return;const u=S.user;
  for(const e of ej){
    if(e.coach){if(e.tid===u){S.job.sec=clamp(S.job.sec-2,0,100);news(`You were ejected against ${T(gm.h===u?gm.a:gm.h).name}. The AD is not thrilled.`);post({h:pick(FANS),n:"",txt:"Our coach just got TOSSED 😭 we love a passionate king though",tag:"Ejection"})}continue}
    const p=PL[e.pid];if(!p)continue;
    if(e.brawl){const n=1+(rnd()<.4?1:0);p.inj=Math.max(p.inj||0,n);p.susp=true;
      wire("Brawl",`The ${CONFS[T(e.tid).conf]} suspended ${p.n} (${T(e.tid).abbr}) ${n} game${n>1?"s":""} after the scuffle in ${gm.label}.`,p.id);
      if(e.tid===u){news(`The commissioner called. ${p.n} is suspended ${n} game${n>1?"s":""} and the program was fined $25,000.`);S.job.sec=clamp(S.job.sec-1.5,0,100);csNow().brawls++}}
    else if(e.tid===u)news(`${p.n} was ejected with two technicals against ${T(gm.h===u?gm.a:gm.h).name}.`);
    if(e.tid===u)csNow().ejF++;else if(gm.h===u||gm.a===u)csNow().ejA++;
  }
  if(ej.some(e=>e.brawl))post({h:pick(FANS),n:"",txt:`Did y'all see ${T(gm.h).abbr}-${T(gm.a).abbr}?? WWE in a college gym 🤼`,tag:"Brawl"});
}

// ===================== COACH MELTDOWN METER =====================
// Live games only. Runs against you, fouls and bad stretches build rage. Spend it: it fires your team up, or gets you a technical.
function rageStep(W,before){
  const g=W.g,u=S.user;if(W.kind!=="user"||g.over)return;const o=opp(g,u);
  const dU=g.score[u]-before.u,dO=g.score[o]-before.o,fl=g.fouls[u]-before.f;
  const hot=isRivalCoach(o)&&coachOf(T(o)).p==="hot"?1.5:1;
  W.rage=clamp((W.rage||0)*.97+Math.max(0,dO*2.1+fl*3.5+(g.run.t===o&&g.run.p>=6?2:0))*hot*demRage(g)-dU*.5,0,100);
}
function rageBar(W){
  if(W.kind!=="user"||W.g.over)return "";const r=Math.round(W.rage||0),ready=r>=40,g=W.g,ct=(g.ctech||{})[S.user]||0;
  const o=opp(g,S.user),bait=isRivalCoach(o)&&coachOf(T(o)).p==="hot";const km=isDem("kiff")&&g.kmode?`<span class="tag ${g.kmode==="hot"?"bad":""}">${g.kmode==="hot"?"🌋 Volcanic tonight":"🧊 Ice cold tonight"}</span>`:"";
  return `<div class="rage"><span>Coach meltdown</span><div class="rbar"><i style="width:${r}%"></i></div><span class="num">${r}</span>
    <button class="small-btn ${ready?"hotbtn":""}" data-act="meltdown" ${ready&&!g.coachOut?"":"disabled"}>${g.coachOut?"Ejected":ready?"Lose it 🤬":"Not mad enough"}</button>${ct?`<span class="tag bad">${ct} T</span>`:""}${bait?'<span class="tag bad">Coach is baiting you</span>':""}${km}</div>`;
}
function meltdown(){
  const W=WATCH;if(!W||W.kind!=="user"||W.g.over||(W.rage||0)<40||W.g.coachOut)return;const g=W.g,u=S.user,o=opp(g,u),r=W.rage;W.rage=0;
  if(Math.random()<.35+r/250+demFit()){g.fire={id:u,until:g.el+180,v:.035};g.mom=clamp((g.mom||0)+(u===g.home?.6:-.6),-1,1);
    W.banner=pick(["You SLAM your clipboard. The bench explodes. The crowd is on its feet!","You rip off your jacket and scream at your guys. They respond!","You stomp onto the court to protest. The refs warn you, but your team is FIRED UP."]);
    say(g,"The coach's tirade fires up the bench!",true);S.cs&&(csNow().fits++);}
  else{g.ctech=g.ctech||{};g.ctech[u]=(g.ctech[u]||0)+1;W.banner="TECHNICAL FOUL on you, coach.";techFTs(g,o,`TECHNICAL on the ${T(u).abbr} coach.`);if(kiffTech(g))W.banner="Technical on you, and your team LOVES it. They're fired up!";
    if(g.ctech[u]>=2){say(g,`The ${T(u).abbr} coach is EJECTED!`,true);coachEject(g);W.banner="You've been EJECTED. Your assistant takes over."}
    csNow().techF++;}
}
function coachEject(g){g.coachOut=true;g.fire={id:S.user,until:9e9,v:isDem("kiff")?.02:-.015};g.ej=(g.ej||[]).concat(g.ej&&g.ej.some(e=>e.coach&&e.tid===S.user)?[]:[{coach:true,tid:S.user}])}

// ===================== CONSPIRACY BOARD =====================
function csNow(){if(!S.cs||S.cs.season!==S.season||S.cs.team!==S.user)S.cs={season:S.season,team:S.user,g:0,ftaF:0,ftaA:0,closeW:0,closeL:0,ghostL:0,techF:0,ejF:0,ejA:0,brawls:0,fits:0,seen:{}};return S.cs}
function csAfter(gm){
  if(!S||S.phase==="h2h")return;const u=S.user;if(gm.h!==u&&gm.a!==u)return;const L=S.lastGame,C=csNow(),o=gm.h===u?gm.a:gm.h;
  C.g++;if(L){C.ftaF+=L.tstat[u].fta;C.ftaA+=L.tstat[o].fta}
  if(Math.abs(gm.hs-gm.as)<=3)gm.winner===u?C.closeW++:C.closeL++;
  for(const th of theories())if(th.ok&&!C.seen[th.k]){C.seen[th.k]=1;post({h:th.by,n:"",txt:`I TOLD Y'ALL. ${th.t}. The evidence: ${th.ev} 📌`,tag:"Conspiracy"})}
}
function theories(){
  if(!S||S.user==null)return [];const C=csNow(),u=S.user,me=T(u),out=[],g=Math.max(1,C.g);
  const ftd=(C.ftaA-C.ftaF)/g;
  out.push({k:"refs",t:"The refs are being paid to hold us down",by:"@WhistleWatch",ev:`Opponents shoot ${f1(Math.abs(ftd))} ${ftd>=0?"more":"fewer"} free throws per game than ${me.abbr}`,bel:clamp(30+ftd*12,3,99),ok:C.g>=8&&ftd>=3,dead:C.g>=8&&ftd<=-1});
  const ap=rankOf(u),net=netOf(u);
  out.push({k:"ap",t:"The AP voters have a secret grudge against us",by:"@PollTruther",ev:ap<=25?`AP No. ${ap} but NET No. ${net}`:`Unranked in the AP but NET No. ${net}`,bel:clamp(25+(Math.min(ap,40)-net)*3,3,99),ok:S.results.length>40&&Math.min(ap,40)-net>=12,dead:ap<=net});
  out.push({k:"close",t:"This team is cursed in close games",by:"@BlackCatBrackets",ev:`${C.closeW}-${C.closeL} in games decided by 3 or fewer`,bel:clamp(20+(C.closeL-C.closeW)*14,3,99),ok:C.closeL>=4&&C.closeL>=C.closeW*2,dead:C.closeW>=C.closeL+2});
  const ghosts=S.schedule?S.schedule.flat().filter(([h,a])=>a===u&&haunted(T(h))).length:0;
  if(ghosts||C.ghostL)out.push({k:"ghost",t:"The ghosts in old gyms are rooting against us",by:"@ParanormalHoops",ev:`${C.ghostL} road loss${C.ghostL===1?"":"es"} in haunted arenas this season`,bel:clamp(35+C.ghostL*20,3,99),ok:C.ghostL>=2,dead:false});
  const U=S.uni&&S.uni.team===u?S.uni:null,bad=U?Object.entries(U.rec).filter(([,r])=>r.w+r.l>=3).map(([k,r])=>[k,r]).sort((a,b)=>a[1].w/(a[1].w+a[1].l)-b[1].w/(b[1].w+b[1].l))[0]:null;
  if(bad)out.push({k:"uni",t:`The ${bad[0]} uniforms are cursed`,by:"@ThreadsAndCurses",ev:`${bad[1].w}-${bad[1].l} wearing them`,bel:clamp(90-bad[1].w/(bad[1].w+bad[1].l)*120,3,99),ok:bad[1].l>=3&&bad[1].w/(bad[1].w+bad[1].l)<.34,dead:bad[1].w/(bad[1].w+bad[1].l)>.7});
  const rv=(S.crec&&Object.entries(S.crec).filter(([,r])=>r.team!=null&&rivalCoaches().includes(r.team)).sort((a,b)=>(b[1].l-b[1].w)-(a[1].l-a[1].w))[0])||null;
  if(rv)out.push({k:"spy",t:`Coach ${rv[0]} has a spy in our film room`,by:"@FilmRoomFiles",ev:`You're ${rv[1].w}-${rv[1].l} against him`,bel:clamp(30+(rv[1].l-rv[1].w)*15,3,99),ok:rv[1].l>=3&&rv[1].l>=rv[1].w+2,dead:rv[1].w>=rv[1].l+2});
  if(S.ncaa&&S.ncaa.seed[u]!=null){const imp=Math.ceil(net/4),sd=S.ncaa.seed[u];out.push({k:"cmte",t:"The selection committee rigged our seed",by:"@BracketBurner",ev:`No. ${sd} seed with a NET of ${net} (that's usually a ${imp} seed)`,bel:clamp(40+(sd-imp)*15,3,99),ok:sd-imp>=2,dead:sd<=imp})}
  else if(S.ncaa&&net<=45)out.push({k:"cmte",t:"The committee left us out on purpose",by:"@BracketBurner",ev:`Missed the field with a NET of ${net}`,bel:90,ok:true,dead:false});
  if(C.techF+C.ejF+C.brawls)out.push({k:"temper",t:"Somebody in this program needs anger management",by:"@ChillPillHoops",ev:`${C.techF} coach technical${C.techF===1?"":"s"}, ${C.ejF} ejection${C.ejF===1?"":"s"}, ${C.brawls} brawl${C.brawls===1?"":"s"}`,bel:clamp(30+(C.techF+C.ejF*2+C.brawls*4)*10,3,99),ok:C.techF+C.ejF*2+C.brawls*4>=5,dead:false});
  return out;
}
function tabConspiracy(){
  const L=theories();
  return `<div class="panel" data-c="bad"><h3>Conspiracy board</h3><p class="muted" style="font-size:13px">What your fans believe is secretly going on. Most of it is nonsense. Some of it has receipts.</p>
    <div class="cork">${L.map((x,i)=>`<div class="note" style="--r:${((i*37)%7-3)*.8}deg"><i class="pin" aria-hidden="true"></i><b>${esc(x.t)}</b><p>${esc(x.ev)}.</p><div class="row" style="justify-content:space-between"><span class="sub">${esc(x.by)}</span><span class="num">${Math.round(x.bel)}% believe it</span></div>
      ${x.ok?'<span class="stamp ok">Confirmed</span>':x.dead?'<span class="stamp no">Debunked</span>':'<span class="stamp">Developing</span>'}</div>`).join("")}</div></div>`;
}

// ===================== THE SECRET WALK-ON =====================
const TOWNS=["Muleshoe, TX","Sweet Lips, TN","Embarrass, MN","Boring, OR","Monkey's Eyebrow, KY","Nothing, AZ","Toad Suck, AR","Peculiar, MO","Hell, MI","Accident, MD","Whynot, NC","Bumpass, VA"];
function secretWalkOn(){
  if(!S.off||S.mp||!S.off.board.length||rnd()>=.35)return;const slot=pick(S.off.board),[a,b]=HT[slot.pos],r=rnd();
  const real=r<.15?88+Math.floor(rnd()*5):r<.5?74+Math.floor(rnd()*7):55+Math.floor(rnd()*8);
  slot.cands.push({pos:slot.pos,st:2,ar:Math.floor(rnd()*ARCH[slot.pos].length),ht:a+Math.floor(rnd()*(b-a+1)),ovr:52,n:genName(),chance:1,cost:0,status:"open",
    sec:{ovr:real,day:4+Math.floor(rnd()*10),town:pick(TOWNS)}});
}
function secretReveal(){
  if(!S||S.phase!=="regular"||S.user==null)return;
  for(const p of T(S.user).roster){if(!p.sec||S.day<p.sec.day)continue;const X=p.sec,old=p.ovr;delete p.sec;p.ovr=X.ovr;
    if(X.ovr>=88){news(`🚨 The walk-on from ${X.town} is a SUPERSTAR. ${p.n} dropped 40 in a closed scrimmage. He's ${X.ovr} OVR.`);wire("Walk-on",`Nobody recruited ${p.n} out of ${X.town}. Now he's one of the best ${p.pos}s in the country.`,p.id);
      post({h:pick(ANALYSTS)[0],n:"",v:true,txt:`Zero stars. Zero offers. ${p.n} from ${X.town} might be a lottery pick. College basketball is undefeated.`,tag:"Walk-on"});unlockSafe("walkon")}
    else if(X.ovr>=74){news(`The walk-on from ${X.town} can really play. ${p.n} is now ${X.ovr} OVR and pushing for minutes.`);post({h:`@${T(S.user).abbr}Nation`,n:"",txt:`${p.n} from ${X.town} is a HOOPER 👀`,tag:"Walk-on"})}
    else news(`The mystery walk-on from ${X.town}, ${p.n}, turns out to be... a nice kid with a decent jumper. ${X.ovr} OVR.`);
  }
}
const unlockSafe=k=>{try{if(typeof ACH!=="undefined"&&ACH[k])unlock(k)}catch(e){}};

// ===================== YOUR COACH'S DEMEANOR =====================
// Who you are on the sideline. Each style has an upside and a cost.
const DEMEANOR={
  fiery:{n:"Fiery",i:"🔥",d:"Lives on the edge of the court.",up:"Meltdowns work more often, and the meter fills faster",down:"More technicals in heated games",q:["We got punched and we punched back. That's who we are.","I'm not apologizing for caring. Not ever.","Somebody in that building made me mad. Good."],lq:["I'm sick to my stomach. We'll fix it, or I'll fix it.","That was soft. I don't do soft.","I'll be in the film room all night. Bring coffee."]},
  ice:{n:"Ice Water",i:"🧊",d:"Never raises his voice. Never blinks.",up:"Your team plays better in close games late",down:"Your meltdowns rarely fire anybody up",q:["We executed. That's all it ever is.","Next possession. Always the next possession.","Nice win. Back to work tomorrow at six."],lq:["We'll learn from it. It's November, or January. Whatever it is.","Credit to them. We'll be fine.","No panic. We look at the tape and get better."]},
  players:{n:"Players' Coach",i:"🤝",d:"His guys would run through a wall for him.",up:"Players stay happier and recruits like you more",down:"Players pick up a few more technicals",q:["That's all them. I just roll the balls out.","Proud of these young men. They love each other.","I told them to go have fun. They did."],lq:["That's on me, not them. I'll be better.","My guys gave everything. I love this team.","We'll stick together. That's what we do."]},
  strict:{n:"Disciplinarian",i:"📏",d:"Shirts tucked in. Phones off. On time is late.",up:"Far fewer player technicals and fewer turnovers",down:"Players get a little grumpier",q:["We took care of the ball. That's the standard.","Discipline won tonight.","Fine. Practice is still at 5 a.m."],lq:["Too many mistakes. Too many.","We'll run tomorrow. A lot.","Nobody gets a day off after that."]},
  show:{n:"Showman",i:"🎤",d:"Wears a suit that costs more than your car.",up:"Your student section gets louder and five-stars notice you",down:"Every loss gets roasted online",q:["Did y'all see that?! Best show in college hoops!","Tell the cameras: we're just getting started.","I'm buying the student section pizza. All of it."],lq:["Even Broadway has an off night.","Bad night. Great outfit, though.","We'll give 'em a better show next time."]},
  motiv:{n:"Motivator",i:"📣",d:"Gives halftime speeches people put on YouTube.",up:"Your team fights back harder when it's trailing late",down:"Gets complacent once he has a lead",q:["I told them at the half: this is OUR building. They believed it.","Heart. You can't scout heart.","Down isn't out. Never has been, never will be."],lq:["I didn't reach them tonight. That's on me.","We'll get back up. We always get back up.","Tough night. Tomorrow is a new speech."]},
  gamble:{n:"Gambler",i:"🎲",d:"Presses, traps and dares you to beat him.",up:"Your defense forces more turnovers",down:"Gambling defense gives up more open threes",q:["We turned them over and ran. That's the whole plan.","Chaos is a ladder. We climbed it.","You live by the trap, you live by the trap."],lq:["They made us pay from deep. We'll still gamble.","Some nights the dice don't roll your way.","We'll keep pressing. That's who we are."]},
  old:{n:"Old School",i:"📼",d:"Still uses a VHS tape for film. Short shorts in practice.",up:"Your team wins the battle on the offensive glass",down:"Five-star recruits think you're out of touch",q:["Box out. Rebound. Win. Same as 1987.","Kids today want highlights. We want rebounds.","Fundamentals. Always fundamentals."],lq:["We didn't box out. I'll show 'em the tape. The VHS.","Soft. In my day we ran till we threw up.","Back to basics. Literally."]},
  kiff:{n:"Kiffen",i:"😎",d:"Young, very handsome, impossibly stylish. Half the country loves him, half can't stand him.",
    up:"Goes viral instantly, elite recruiter, students go wild, and his technicals fire the team up",down:"Love him or hate him: every post gets roasted too, and his mood flips from ice cold to volcanic game to game",
    q:["Scoreboard. 😎","Tell your friends.","Ask the other bench how that felt.","We do this. Get used to it.","Somebody check on their coach. 🫡","Shoutout the students. Y'all were unreal.","Easy money. Back at it tomorrow.","That's what happens when you talk on Twitter all week.","Pretty good night to be us.","Not bad for a pretty boy, huh?"],
    lq:["We'll see them again. And I'll be smiling.","Bad night. Great hair, though.","Haters can enjoy this one. It's the only one they get.","I'll take the blame. And the next win.","Lost a game, not my swagger.","Back to work. Phone's still ringing with recruits, by the way."]},
  tac:{n:"Tactician",i:"🧠",d:"Has a whiteboard in his car.",up:"Your game plan fits a little better every game",down:"Tirades fall flat, and fans call you boring",q:["The zone gave them problems. As expected.","Our ball-screen coverage was the difference.","We had a plan. They didn't adjust."],lq:["They solved our zone. I'll solve them back.","Wrong coverage on the late action. My fault.","Back to the whiteboard."]},
};
const LOOKS={zip:"Quarter-zip",kiff:"Visor & aviators",suit:"Three-piece suit",blazer:"Team blazer",tux:"Tuxedo",vest:"Sweater vest",turtle:"Black turtleneck",polo:"Team polo",track:"Tracksuit",hoodie:"Hoodie",wind:"Windbreaker + headset",towel:"Towel on the shoulder",cowboy:"Cowboy hat & bolo",hawaii:"Hawaiian shirt",ugly:"Ugly holiday sweater",jersey:"Throwback jersey",shorts:"Short shorts & whistle"};
const dem=()=>S&&S.phase!=="h2h"&&!S.mp&&S.coach&&S.coach.dem||null;
const isDem=k=>dem()===k;
function coachName(){return (S.coach&&S.coach.name)||"Coach"}
function demRage(g){return isDem("fiery")?1.35:isDem("ice")?.6:isDem("kiff")?(g&&g.kmode==="calm"?.7:1.6):1}
function demFit(){return isDem("kiff")?.15:isDem("fiery")?.1:isDem("motiv")?.05:isDem("ice")?-.15:isDem("tac")?-.1:0}
function demRec(st){return isDem("kiff")?(st===5?.09:.06):isDem("players")?.03:isDem("show")&&st===5?.04:isDem("old")&&st===5?-.04:0}
// Does a technical on your team stick? Disciplinarians stop most of them; players' coaches let a few more happen.
function demTechOK(id){if(!S||id!==S.user)return true;return isDem("strict")?Math.random()<.45:true}
function demAfter(gm){
  const D=DEMEANOR[dem()];if(!D)return;const u=S.user;if(gm.h!==u&&gm.a!==u)return;const won=gm.winner===u,t=T(u);
  if(isDem("players"))for(const p of t.roster)if(p.rel!=null)p.rel=Math.min(100,p.rel+.6);
  if(isDem("strict")||isDem("ceo"))for(const p of t.roster)if(p.rel!=null)p.rel=Math.max(0,p.rel-(isDem("ceo")?.2:.3));
  if(isDem("rock")&&gm.h===u&&!gm.neutral&&S.ss&&S.ss.team===u)S.ss.energy=Math.min(100,S.ss.energy+1);
  if(isDem("show")&&gm.h===u&&!gm.neutral&&S.ss&&S.ss.team===u)S.ss.energy=Math.min(100,S.ss.energy+1);
  if(isDem("kiff")){if(gm.h===u&&!gm.neutral&&S.ss&&S.ss.team===u)S.ss.energy=Math.min(100,S.ss.energy+2);kiffPost(gm,won)}
  if(Math.random()<.55)post({h:`@Coach${coachName().replace(/\W/g,"")||t.abbr}`,n:`Coach ${coachName()}`,v:true,txt:`${pick(won?D.q:D.lq)} ${coachCtxLine(GCTX,true)}`.trim(),tag:"Postgame",mine:true,rep:reactions(won?"mine":"rivalWon",{}),likes:clout(won?2:1)});
  if(isDem("show")&&!won&&Math.random()<.6)post({h:pick(FANS),n:"",txt:pick(["Coach dressed like a disco ball and still lost 💀","Maybe spend less on suits and more on defense 🙃","The outfit won. The team didn't."])});
  if(isDem("tac")&&won&&Math.random()<.3)post({h:pick(FANS),n:"",txt:"We won but watching that offense is like reading a tax form 😴"});
}
function demeanorPanel(){
  const C=S.coach,cur=C.dem||null,look=C.look||"zip";
  return `<div class="panel" data-c="blue"><div class="row" style="justify-content:space-between"><h3>Your coach</h3>${cur?`<span class="tag">${DEMEANOR[cur].i} ${esc(DEMEANOR[cur].n)}</span>`:'<span class="tag amber">Pick a demeanor</span>'}</div>
    <div class="row"><label for="coachName" class="sub">Name</label><input id="coachName" class="nm" maxlength="22" placeholder="Your name" value="${esc(C.name||"")}" style="width:min(100%,240px)"></div>
    <h3>Demeanor</h3><div class="schemes dem">${Object.entries(DEMEANOR).map(([k,x])=>`<button class="scheme ${cur===k?"on":""}" data-act="demPick" data-k="${k}" aria-pressed="${cur===k}"><b>${x.i} ${esc(x.n)}${USER_ONLY.has(k)?' <span class="tag amber">Only you</span>':""}</b><small>${esc(x.d)}</small><small class="up">+ ${esc(x.up)}</small><small class="down">− ${esc(x.down)}</small></button>`).join("")}</div>
    <h3>Sideline look</h3><div class="lookgrid"><div class="lookprev">${coachSVG(look,T(S.user),110)}<b>${esc(LOOKS[look]||"")}</b></div><div class="looks">${Object.entries(LOOKS).map(([k,n])=>`<button class="lookbtn ${look===k?"on":""}" data-act="demLook" data-k="${k}" aria-pressed="${look===k}" title="${esc(n)}">${coachSVG(k,T(S.user),58)}<span>${esc(n)}</span></button>`).join("")}</div></div>
    <p class="muted" style="font-size:13px">You can change your style any time. Your postgame quotes on Courtside match it.</p></div>`;
}

// A little sideline figure in your team colors wearing the look you picked.
function coachSVG(look,t,w){
  const c1=t.c1,c2=t.c2,skin="#c98d6a",dark="#1b2030",white="#f2f4f8";
  const body={zip:[c1,c2],suit:["#2c3242",white],blazer:[c1,white],tux:["#111",white],vest:[c2,white],turtle:["#151515","#151515"],polo:[c1,c1],track:[c1,c2],hoodie:["#3a4152","#3a4152"],
    wind:[c2,c1],towel:["#2c3242",white],cowboy:["#6b4a2b",white],hawaii:["#e85d5d","#ffd84d"],ugly:["#c23b3b","#2f8f4e"],jersey:[c1,c2],shorts:[c1,c2]}[look]||[c1,c2];
  const [m,s2]=body;let extra="",legs=dark,shirt="";
  if(look==="suit"||look==="blazer"||look==="towel")shirt=`<path d="M44 40 L50 56 L56 40 Z" fill="${white}"/><path d="M48.5 43 L51.5 43 L52.5 58 L50 61 L47.5 58 Z" fill="${look==="blazer"?c2:c1}"/>`;
  if(look==="tux")shirt=`<path d="M44 40 L50 60 L56 40 Z" fill="${white}"/><path d="M45 43 L50 45 L55 43 L55 47 L50 45 L45 47 Z" fill="#111"/>`;
  if(look==="vest")shirt=`<path d="M41 42 L50 62 L59 42 L59 66 L41 66 Z" fill="${c1}" opacity=".9"/><path d="M47 41 L50 47 L53 41 Z" fill="${white}"/>`;
  if(look==="zip")shirt=`<path d="M45 39 L50 47 L55 39" stroke="${s2}" stroke-width="2.5" fill="none"/><line x1="50" y1="47" x2="50" y2="68" stroke="${s2}" stroke-width="1.5"/>`;
  if(look==="polo"||look==="jersey"||look==="shorts")shirt=`<text x="50" y="62" text-anchor="middle" font-family="Chakra Petch,sans-serif" font-weight="700" font-size="${look==="polo"?7:12}" fill="${c2}">${look==="polo"?esc(t.abbr):"1"}</text>`;
  if(look==="track")shirt=`<line x1="38" y1="44" x2="34" y2="72" stroke="${s2}" stroke-width="3"/><line x1="62" y1="44" x2="66" y2="72" stroke="${s2}" stroke-width="3"/>`,legs=m;
  if(look==="hoodie")shirt=`<path d="M40 38 Q50 30 60 38" stroke="#2a303d" stroke-width="6" fill="none"/><rect x="43" y="58" width="14" height="8" rx="2" fill="#2a303d"/>`;
  if(look==="hawaii")shirt=[[42,48],[56,52],[47,62],[58,64],[40,64]].map(([x,y])=>`<circle cx="${x}" cy="${y}" r="3" fill="${s2}"/>`).join("");
  if(look==="ugly")shirt=`<path d="M38 52 h24" stroke="${white}" stroke-width="3" stroke-dasharray="3 3"/><path d="M50 56 l-5 9 h10 z" fill="${s2}"/>`;
  if(look==="cowboy")shirt=`<path d="M46 41 L50 50 L54 41" stroke="#d9b45b" stroke-width="2" fill="none"/><circle cx="50" cy="50" r="2.5" fill="#d9b45b"/>`,extra=`<ellipse cx="50" cy="17" rx="21" ry="4.5" fill="#6b4a2b"/><path d="M39 17 Q40 3 50 4 Q60 3 61 17 Z" fill="#7d5733"/>`;
  if(look==="wind")extra=`<path d="M36 24 Q36 6 50 6 Q64 6 64 24" stroke="#111" stroke-width="3" fill="none"/><rect x="32" y="20" width="6" height="10" rx="2" fill="#111"/><path d="M34 30 Q36 36 44 35" stroke="#111" stroke-width="2" fill="none"/>`;
  if(look==="towel")extra=`<path d="M56 38 L64 40 L62 70 L56 68 Z" fill="${white}" opacity=".95"/>`;
  if(look==="shorts")legs=m,extra=`<line x1="50" y1="38" x2="44" y2="56" stroke="#999" stroke-width="1"/><rect x="42" y="55" width="5" height="3" rx="1" fill="#ccc"/>`;
  if(look==="kiff")shirt=`<path d="M45 39 L50 47 L55 39" stroke="${white}" stroke-width="2.5" fill="none"/>`,extra=`<path d="M38 15 Q50 8 62 15 L66 18 L38 18 Z" fill="${c1}"/><rect x="36" y="17" width="30" height="3" rx="1.5" fill="${c2}"/><rect x="42" y="21" width="7" height="4" rx="2" fill="#111"/><rect x="51" y="21" width="7" height="4" rx="2" fill="#111"/><line x1="49" y1="22.5" x2="51" y2="22.5" stroke="#111" stroke-width="1"/>`;
  if(look==="turtle")shirt=`<rect x="44" y="34" width="12" height="7" rx="3" fill="#151515"/>`;
  const legLen=look==="shorts"?[86,92]:[86,104];
  return `<svg class="coachfig" viewBox="0 0 100 112" width="${w}" height="${Math.round(w*1.12)}" aria-hidden="true">
    <ellipse cx="50" cy="108" rx="22" ry="3.5" fill="rgba(0,0,0,.35)"/>
    <rect x="41" y="84" width="7.5" height="${look==="shorts"?8:20}" rx="2" fill="${legs}"/><rect x="51.5" y="84" width="7.5" height="${look==="shorts"?8:20}" rx="2" fill="${legs}"/>
    ${look==="shorts"?`<rect x="42" y="92" width="5.5" height="12" fill="${skin}"/><rect x="52.5" y="92" width="5.5" height="12" fill="${skin}"/><rect x="41" y="98" width="7.5" height="5" fill="${white}"/><rect x="51.5" y="98" width="7.5" height="5" fill="${white}"/>`:""}
    <rect x="39" y="103" width="10" height="4" rx="2" fill="${look==="cowboy"?"#5a3b20":"#0d0f16"}"/><rect x="51" y="103" width="10" height="4" rx="2" fill="${look==="cowboy"?"#5a3b20":"#0d0f16"}"/>
    <path d="M36 42 Q37 36 44 36 L56 36 Q63 36 64 42 L66 86 L34 86 Z" fill="${m}"/>
    <path d="M36 42 L28 66 L33 68 L39 50 Z" fill="${m}"/><path d="M64 42 L72 66 L67 68 L61 50 Z" fill="${m}"/>
    <circle cx="30.5" cy="68" r="3.5" fill="${skin}"/><circle cx="69.5" cy="68" r="3.5" fill="${skin}"/>
    ${shirt}
    <rect x="46" y="29" width="8" height="8" fill="${skin}"/><circle cx="50" cy="22" r="10" fill="${skin}"/><path d="M40 21 Q41 10 50 10 Q60 10 60 21 Q57 15 50 15 Q43 15 40 21 Z" fill="#3b2a1e"/>
    <circle cx="46.5" cy="23" r="1.1" fill="#222"/><circle cx="53.5" cy="23" r="1.1" fill="#222"/><path d="M46.5 27.5 Q50 29.5 53.5 27.5" stroke="#6b3b2b" stroke-width="1.2" fill="none"/>
    ${extra}</svg>`;
}
function coachLine(){if(isMP()||!S.coach)return "";const D=DEMEANOR[S.coach.dem],t=T(S.user);if(!D&&!S.coach.name)return "";
  return `<div class="coachline">${coachSVG(S.coach.look||"zip",t,34)}<span>Coach ${esc(S.coach.name||"")}${D?` · ${D.i} ${esc(D.n)}`:""} · ${esc(LOOKS[S.coach.look||"zip"])}</span></div>`}

// Kiffen gets involved with everybody: the other coach, their players, the refs, the students.
function kiffPost(gm,won){
  const u=S.user,me=T(u),o=T(gm.h===u?gm.a:gm.h),oc=coachOf(o),star=o.roster.slice().sort((a,b)=>b.ovr-a.ovr)[0],r=Math.random();
  const lines=won?[
    [`Hey @Coach${oc.n.split(" ").pop()}, the handshake line is that way 👉`,"coach"],[`Great effort by ${star.n}. Shame about the scoreboard. 😘`,"player"],
    [`Even the refs couldn't stop us tonight. Appreciate you fellas 🦓😎`,"refs"],[`${S.ss&&S.ss.team===u?S.ss.name:"Our students"}, y'all are the best in America. Drinks on me. (Root beer. Compliance is watching.)`,"students"],
    [`${o.name} fans, I saw your signs. Cute. 🫶`,"fans"],[`Coach ${oc.n} said what about us this week? Couldn't hear him over the crowd.`,"coach"]]:[
    [`Refs gave ${o.abbr} a nice little gift tonight. Hope they enjoyed it. 🎁🦓`,"refs"],[`Congrats ${o.name}. Enjoy it, we'll see you again.`,"coach"],
    [`${star.n} had a night. I'm already recruiting his little brother. 👀`,"player"],[`Students, keep your heads up. We're gonna make it up to you. Free pizza Thursday.`,"students"]];
  if(Math.random()>.75)return;const [txt,who]=pick(lines),viral=Math.random()<.35;
  const p={h:`@Coach${coachName().replace(/\W/g,"")||me.abbr}`,n:`Coach ${coachName()}`,v:true,txt,tag:viral?"🔥 Viral":"You",mine:true,viral,likes:clout(viral?25+Math.random()*30:4)};
  p.rep=reactions("mine",{});
  if(who==="coach"){p.rep.unshift({h:coachHandle(o),n:`Coach ${oc.n}`,v:true,txt:coachSays(o,"reply",1)});if(isRivalCoach(o.id))addBeef(o,8)}
  if(who==="player")p.rep.unshift({h:`@${star.n.replace(/\W/g,"")}${star.no}`,n:star.n,txt:pick(["Lol ok coach 🙄","See you next time 😤","Respect. But we coming.","He's in my mentions again 💀"])});
  if(who==="refs"){p.rep.unshift({h:"@CBBOfficials",n:"Officials Association",v:true,txt:"We do not comment on individual coaches' social media posts."});if(Math.random()<.3){S.job.sec=clamp(S.job.sec-.5,0,100);news("The conference reminded you, again, not to post about officials.")}}
  if(who==="students"&&S.ss&&S.ss.team===u)S.ss.energy=Math.min(100,S.ss.energy+3);
  post(p);if(viral)wire("Viral",`Coach ${coachName()} is trending again after the ${gm.label} game.`);
}
// His technicals light a fire under the team instead of hurting it.
function kiffTech(g){if(!isDem("kiff"))return false;g.fire={id:S.user,until:g.el+180,v:.035};g.mom=clamp((g.mom||0)+(S.user===g.home?.5:-.5),-1,1);say(g,"The technical FIRES UP the bench. The students are going berserk!",true);return true}
const themeMax=()=>isDem("kiff")?6:THEME_MAX;

// ===================== COACHES WITH REAL PERSONALITIES =====================
// Every AI coach gets a personality, a quirk, a catchphrase and a feud level with you.
// Their quotes are built from opener + line + closer pieces, so they rarely say the same thing twice.
Object.assign(CPERS,{
  zen:["Zen Master","Meditates before tip-off. Talks about 'the journey' after blowouts."],
  grump:["Grump","Hates the media, hates the schedule, hates your mascot."],
  folksy:["Folksy","Every answer is a story about his granddaddy's farm."],
  petty:["Petty","Remembers every slight since 2011. Keeps receipts."],
  young:["Young Gun","32 years old, 400k followers, still thinks he's a player."]});
const QUIRKS=["chews a towel all game","has worn the same lucky socks since 2009","quotes Rocky in every press conference","drinks six Diet Cokes a game","never sits down, ever","keeps a rubber duck on the bench","does push-ups at midcourt after wins","refers to himself in the third person","carries a clipboard with nothing written on it","wears sunglasses indoors","has a bulldog named Defense","eats sunflower seeds nonstop","writes poems about box scores","takes a victory lap after every win","once broke a floorboard stomping","hums Sinatra during free throws","still uses a flip phone","brings his mom to every road game","has a tattoo of his own playbook","yells 'BUCKETS' at nobody in particular"];
const CATCH=["Defense travels.","Ball don't lie.","We hoop.","Next man up.","Nobody's coming to save us.","Run it back.","Stay hungry.","Chop wood, carry water.","Bring your hard hat.","Pressure is a privilege.","Earn it.","All gas, no brakes.","Trust the process. Mine, not yours.","Rebounds win championships.","Be where your feet are.","Iron sharpens iron.","Hard work beats talent.","Win the day.","It is what it is.","Respect none, fear none."];
const COPEN={
  old:["Back in my day,","I've been doing this 31 years.","Listen here.","Let me tell you something.","Fundamentals, son.","I'll keep it simple.","I don't care about your highlights.","Old man here, but"],
  hot:["I'm gonna say it.","You want honesty? Fine.","Write this down.","I don't care who hears this.","Here's the truth.","Let's be real.","I'm not biting my tongue.","Nope. Not doing the nice thing."],
  rec:["Ask any five-star in the country.","My phone's been ringing all week.","Recruits are watching, so","Funny story from a home visit:","Talked to three of their commits today.","I just landed from a recruiting trip.","Moms love me, so","Every kid in America knows"],
  show:["Lights, cameras, ACTION.","Ladies and gentlemen,","Bring the cameras closer.","Is this thing on?","You're welcome, America.","Showtime, baby.","Grab your popcorn.","Somebody get me a microphone."],
  tac:["Statistically speaking,","I watched 14 hours of film.","Their pick-and-roll coverage tells me","The numbers say","From a schematic standpoint,","I drew it up last night.","Possession by possession,","Analytics don't lie:"],
  zen:["Breathe in.","The river flows.","Basketball is a journey.","I meditated on this.","The scoreboard is an illusion, but","Peace be with them.","Namaste.","Be like water."],
  grump:["Ugh.","Do I have to answer this?","Nobody asked, but","I hate these press conferences.","Next question. Fine.","Whatever.","Don't make me talk about it.","I'm tired and"],
  folksy:["Well, my granddaddy used to say","Down on the farm we'd say","Bless their hearts.","Like my mama always said,","That reminds me of a mule we had.","Shoot,","Folks back home know","Y'all, I tell you what,"],
  petty:["I remember 2014. They know what they did.","Not that I'm keeping score, but","I have the receipts.","Funny how they forget","I screenshot everything.","Interesting.","Noted.","Remember when they said we couldn't win? I do."],
  young:["Bro.","No cap,","Lowkey,","On God,","Real talk,","Fr fr,","Let me cook.","It's giving"]};
const CBODY={
  pre:[["{me} are a good team. We respect them.","{mc} does a nice job. We'll have to play well.","{me} come in hot. Should be fun.","We know {star} can fill it up. We'll have a plan.","It's a big game for both programs.","I like {mc}. Good person. Tomorrow I won't."],
       ["{me} haven't seen a crowd like {arena}.","{star} better bring his A-game, because we're bringing ours.","We've been circling {me} on the calendar.","{mc} talks a lot. We'll see on the court.","{me} are overrated, and tomorrow everybody finds out.","I'm 'not worried' about {me}. That's all I'll say."],
       ["I can't stand {me}. Never have.","{mc} isn't a real coach. Real coaches don't do what he does.","We're going to embarrass {me}. Put it on the board.","I'd rather lose to anyone in America than {me}.","{star} is soft and we're going to prove it.","If {mc} shakes my hand tomorrow, I'm not shaking back."]],
  won:[["Nice win for our guys. Credit to {me}.","We made more plays. Simple as that.","Good battle with {mc}. We'll see them again.","{star} was tough. We were tougher.","We're {rec} against them now. Just keep working.","Proud of this group."],
       ["Told everybody. {me} weren't ready.","That's {rec} against {mc}. Not that I'm counting.","Somebody check on {star}. We locked him up.","{me} fans were awful quiet at the end.","Hope {mc} enjoyed the bus ride home.","We wanted that one. Bad."],
       ["{me} got exactly what they deserved.","{mc} should be embarrassed. I would be.","Cry about it, {ma}.","Tell {star} to look at the scoreboard.","That one's going on my wall. Framed.","I'll be thinking about {mc}'s face all summer."]],
  lost:[["{me} were better tonight. Credit to them.","Hats off to {mc}. Good game plan.","We'll be back. Lot of basketball left.","{star} hit tough shots. That happens.","Not our night. Back to the gym.","Good team over there."],
       ["They got the whistle. I'll leave it at that.","{me} got lucky and they know it.","I'm not impressed. They won, fine.","See you in the rematch, {mc}.","{star} flopped his way to that one.","Enjoy it. It won't last."],
       ["I'd lose to {me} a thousand times before I respect them.","{mc} didn't beat us. The refs did.","That's the last time {me} celebrate on our floor. Promise.","{star} can have his night. We'll have the season.","I'm already watching film on {me}. All night. Every night.","Hope that win keeps {mc} warm in March."]],
  steal:[["Great kid. We're thrilled he picked us over {me}.","Recruiting is a battle. We won this one.","He felt the love here. Simple.","{mc} recruited him hard. We recruited harder.","Welcome to the family.","That's a special young man."],
       ["Another one picks us over {me}.","Must sting over at {ma}.","He saw through {mc}'s pitch.","Recruiting isn't hard when you're us.","Ask {me} how signing day went.","Sorry, {mc}. Not sorry."],
       ["{me} can keep their facilities. Kids want us.","I took him out of {mc}'s living room. Literally.","That's three straight they've lost to us on the trail.","Tell {mc} to keep crying on social media.","{me} recruited him for two years. I needed one dinner.","Imagine losing a recruit to me. {mc} doesn't have to imagine."]],
  reply:[["I saw what {mc} said. Respectfully, we'll talk on the court.","Big talk from {ma}. Okay.","Love the passion, {mc}.","I don't do social media beef. Usually.","We'll answer in person.","Cute post, coach."],
       ["{mc} wants attention. I'll give him some on game day.","Bold words from a guy who's {rec} against me.","Screenshot taken, {mc}.","Bulletin board material. Thank you.","My players read that. Big mistake.","You poked the bear, {ma}."],
       ["{mc} can say whatever he wants from behind a phone.","Delete your account, coach.","I've been waiting for this. Let's go.","You want war? You got it.","My guys are going to make {mc} eat every word.","See you soon, {mc}. Bring a helmet."]]};
const CCLOSE={old:["Box out.","That's basketball.","Now get off my lawn.","Practice is at six.","Same as it ever was.",""],hot:["😤","Period.","I said what I said.","Fine me.","Don't @ me.",""],rec:["See you on signing day.","Recruits, call me.","📲","Ask around.","The trail never sleeps.",""],show:["🎤⬇️","You're welcome.","Tune in.","#Showtime","Bring the cameras.",""],
  tac:["Watch the film.","📊","Next possession.","The numbers agree.","Adjustments win.",""],zen:["🧘","Peace.","The journey continues.","Be the river.","Breathe out.",""],grump:["Next question.","I'm going home.","Ugh.","Whatever.","Can I leave now?",""],folksy:["Bless 'em.","That's all I know.","Y'all have a good night.","Pass the sweet tea.","Amen.",""],
  petty:["🧾","Noted.","I'll remember this.","Receipts saved.","Interesting.",""],young:["💯","🔥🔥","Let's gooo","No cap.","We outside.",""]};
function coachTraits(t){coachOf(t);if(t.cqk==null){t.cqk=Math.floor(Math.random()*QUIRKS.length);t.cph=Math.floor(Math.random()*CATCH.length);t.cyr=1+Math.floor(Math.random()*28)}return {quirk:QUIRKS[t.cqk],catch:CATCH[t.cph],yrs:t.cyr}}
function beefOf(t){S.beef=S.beef||{};return S.beef[coachOf(t).n]||0}
function addBeef(t,v){S.beef=S.beef||{};const k=coachOf(t).n;S.beef[k]=clamp((S.beef[k]||0)+v,0,100)}
const beefTier=b=>b>=60?2:b>=25?1:0;
const BEEF_LBL=["Cordial","Heated","All-out war"];
function myStar(){const t=T(S.user);return t.roster.slice().sort((a,b)=>b.ovr-a.ovr)[0]}
function coachSays(t,sit,extra){
  const c=coachOf(t),tr=coachTraits(t),tier=Math.min(2,beefTier(beefOf(t))+(extra||0)),me=T(S.user),R=crec(t);
  const fill=s=>s.replace(/\{me\}/g,me.name).replace(/\{ma\}/g,me.abbr).replace(/\{mc\}/g,S.coach&&S.coach.name?`Coach ${S.coach.name}`:`their coach`)
    .replace(/\{star\}/g,(myStar()||{n:"their star"}).n).replace(/\{arena\}/g,t.arena).replace(/\{rec\}/g,sit==="lost"||sit==="won"?`${R.l}-${R.w}`:`${R.l}-${R.w}`);
  const open=pick(COPEN[c.p]||COPEN.old),body=fill(pick(CBODY[sit][tier])),close=pick(CCLOSE[c.p]||CCLOSE.old),cp=Math.random()<.22?" "+tr.catch:"";
  const useO=Math.random()<.75,b2=useO&&/[,:]$/.test(open)&&/^(We|I|That|Not|Our|They|Nice|Good|Great|Hats|Credit|It's|Big|Tell|Somebody|See|Enjoy|Cute|Bold|Love|Recruiting|Welcome|Must|Another|Ask|Sorry|Delete|Bulletin|My|You|Screenshot|Hope|Cry|If|Imagine|Proud|Told|Simple|He|This)\b/.test(body)?body[0].toLowerCase()+body.slice(1):body;
  return `${useO?open+" ":""}${b2}${cp}${close?" "+close:""}`.replace(/\s+/g," ").trim();
}
const coachHandle=t=>`@Coach${coachOf(t).n.split(" ").pop()}${t.abbr}`;

// ===== Overrides of the earlier rival-coach screens, now with traits and feuds =====
function rivalCoachCard(gm){
  const u=S.user,o=gm.h===u?gm.a:gm.h;if(!isRivalCoach(o))return "";const t=T(o),c=coachOf(t),R=crec(t),tr=coachTraits(t),b=beefOf(t);
  S.cq=S.cq||{};const k=gameKey(gm)+S.season;const q=S.cq[k]||(S.cq[k]=coachSays(t,"pre"));
  return `<div class="panel rivc" style="--c1:${t.c1}"><div class="row" style="justify-content:space-between"><h3>Rival coach · ${esc(c.n)}</h3><span class="tag ${R.w>R.l?"good":R.l>R.w?"bad":""}">You're ${R.w}-${R.l} vs him</span></div>
    <p class="sub">${esc(t.name)} · ${esc(CPERS[c.p][0])} · Year ${tr.yrs}. ${esc(CPERS[c.p][1])} He ${esc(tr.quirk)}.</p>
    ${beefMeter(b)}<blockquote class="trash"><p>"${esc(q)}"</p><cite>Coach ${esc(c.n)}, ${esc(t.abbr)}</cite></blockquote>
    ${isMP()?"":`<div class="row"><button class="small-btn" data-act="cpost" data-k="callout" data-id="${t.id}">Fire back on Courtside</button></div>`}</div>`;
}
function beefMeter(b){return `<div class="beef"><span>Feud</span><div class="bbar"><i style="width:${b}%"></i></div><b>${BEEF_LBL[beefTier(b)]}</b></div>`}
function rivalAfter(gm){
  if(!S||S.phase==="h2h")return;const u=S.user;if(gm.h!==u&&gm.a!==u)return;const o=gm.h===u?gm.a:gm.h;if(!isRivalCoach(o))return;const t=T(o),R=crec(t),won=gm.winner===u;
  won?R.w++:R.l++;addBeef(t,won?8:3);
  const p={h:coachHandle(t),n:`Coach ${coachOf(t).n}`,v:true,txt:`${coachSays(t,won?"lost":"won")} ${coachCtxLine(GCTX,false)}`.trim(),tag:"Rival"};
  p.rep=reactions(won?"rivalLost":"rivalWon",{t});p.likes=clout(won?3:2);post(p);
}
// Rival coaches who flip your recruits gloat about it now.
function rivalPoach(c){const t=T(c.rvt);news(`${c.n} (${c.st}★ ${c.pos}) picked ${t.name} over you. Coach ${c.rv} got him.`);addBeef(t,10);
  post({h:`@${c.n.replace(/\W/g,"")}`,n:c.n,txt:`Committed!! 💍 #${t.abbr}`,tag:"Recruiting"});
  post({h:coachHandle(t),n:`Coach ${c.rv}`,v:true,txt:coachSays(t,"steal"),tag:"Rival",rep:reactions("steal",{t}),likes:clout(2)})}
function rivalPanel(){
  const ids=rivalCoaches();if(!ids.length)return "";
  return `<div class="panel" data-c="bad"><h3>Rival coaches</h3><div class="rcards">${ids.map(id=>{const t=T(id),c=coachOf(t),R=crec(t),tr=coachTraits(t),b=beefOf(t);
    return `<div class="rcard" style="--c1:${t.c1}"><div class="row" style="justify-content:space-between;flex-wrap:nowrap">${badge(t)}<span class="wl ${R.w>=R.l?"w":"l"}">${R.w}-${R.l}</span></div>
      <b>Coach ${esc(c.n)}</b><span class="sub">${esc(CPERS[c.p][0])} · Year ${tr.yrs} at ${esc(t.name)}</span><span class="sub">Quirk: ${esc(tr.quirk)}</span><span class="sub">Catchphrase: "${esc(tr.catch)}"</span>${beefMeter(b)}</div>`}).join("")}</div>
    <p class="muted" style="font-size:13px">Feuds heat up when you beat them, call them out, or lose recruits to them. Hotter feuds mean nastier quotes and wilder games.</p></div>`;
}

// ===================== THE MEDIA MACHINE =====================
// How loud the internet gets for you: program size, ranking and a Showman's flair.
function clout(mult){const t=T(S.user),r=rankOf(S.user);return Math.round((300+t.pres*500)*(r<=5?6:r<=25?3:1)*(isDem("kiff")?3:isDem("show")?2:1)*(mult||1)*(.6+Math.random()*.9))}
const RFAN=["@HoopsHeadHank","@BracketBrianna","@CourtsideCass","@MidMajorMike","@BuzzerBeaterBeth","@TheBubbleBoy","@NETrankNerd","@ZoneDefenseZoe","@SixthManSam","@OneAndDoneDev","@BankShotBarb","@PostUpPete","@FullCourtFiona","@DunkCityDan","@AlleyOopAva"];
const RX={
  mine:["THIS IS MY COACH 😤🔥","Coach is cooking","Tattooing this on my arm","Chills. Actual chills.","This man gets it","Sending this to every recruit I know","Run through a wall for this man","Frame this post","Coach said what we were all thinking","We're so back","Season tickets: purchased","I'd die for this program","Love it. LOVE IT.","Coach doesn't miss","Petition to make this the team motto"],
  them:["Ratio + you're overrated","Big talk, small trophy case","Your coach types like he coaches: badly","Can't wait to watch you lose in round one","Someone take his phone away","Delete this","Who asked?","Bold words for a team that can't shoot","Screenshotting this for March","Cope","This is why nobody likes {ma}","Lol. Lmao, even.","Weird flex","My grandma could guard your best player"],
  neutral:["The drama in college hoops is unmatched 🍿","Grabbing popcorn","This sport is so unserious and I love it","Somebody get these coaches in a cage match","Appointment viewing next time they play","Not the coaches beefing 😭","This is better than the games","Courtside never sleeps"],
  analyst:["{mc} is building something at {me}. The swagger is real.","Bulletin-board material. Don't be shocked if this fires up the other locker room.","Love the confidence from {mc}. Now go back it up.","This is exactly the kind of energy recruits notice.","Media training session incoming for {mc}?","Say what you want, people are talking about {me}."],
  player:["Coach said it 🗣️","Locked in. 🔒","We ride for coach 💯","Back the man up. Let's work.","That's our guy 😤"]};
function fillRx(s,o){const me=T(S.user),pre=Math.random()<.35&&!/^(Coach|\{|[A-Z]{2})/.test(s)?pick(["Honestly? ","Ngl ","Okay but ","Not gonna lie, ","Yo ","Real ones know: "]):"";if(pre&&!/^I\b/.test(s))s=s[0].toLowerCase()+s.slice(1);return pre+s.replace(/\{me\}/g,me.name).replace(/\{ma\}/g,me.abbr).replace(/\{mc\}/g,S.coach&&S.coach.name?`Coach ${S.coach.name}`:"the coach")+pick(["","",""," 😂"," 🔥"," 💀"," 👀"," 😤"," 🍿"," 🫡"])}
function reactions(kind,o){
  const me=T(S.user),out=[],n=3+Math.floor(Math.random()*3),star=myStar();
  const add=(pool,h,nm,v)=>out.push({h,n:nm||"",v:!!v,txt:fillRx(pick(pool),o),likes:Math.round(clout(.08))});
  const fanMe=`@${me.abbr}Nation`;
  if(kind==="rivalWon"||kind==="steal"){add(RX.them,pick(RFAN));add(RX.neutral,pick(RFAN));add(["Not a great look for {me}","{mc} has to answer this","Oof. Tough day for {ma} fans"],pick(ANALYSTS)[0],"",true);add(["We'll remember this 😤","Circle the date","Rematch can't come soon enough"],fanMe,`${me.name} Nation`)}
  else if(kind==="rivalLost"){add(RX.mine,fanMe,`${me.name} Nation`);add(["Excuses, excuses 😂","Cry harder, coach","He's mad mad"],pick(RFAN));add(RX.neutral,pick(RFAN))}
  else{add(RX.mine,fanMe,`${me.name} Nation`);add(RX.them,pick(RFAN));if(isDem("kiff")){add(["Most handsome man in college basketball and it isn't close 😍","I'd run through a wall for this coach","He's so annoying. I can't stop watching.","Coach could sell sand in the desert"],pick(RFAN));add(["Most overrated coach in America","Somebody humble this man please","Classless. Again.","Unfollowing. (I will not unfollow.)"],pick(RFAN));add(["Love him or hate him, {mc} is the most talked-about coach in the sport.","Every recruit in America just saw that post. That's the point."],pick(ANALYSTS)[0],"",true)}add(RX.neutral,pick(RFAN));if(Math.random()<.7)add(RX.analyst,pick(ANALYSTS)[0],"",true);
    if(star&&Math.random()<.6)add(RX.player,`@${star.n.split(" ")[0]}${star.no}`,star.n)}
  if(GCTX&&kind!=="steal")return ctxReplies(GCTX,kind,3).concat(out.slice(0,isDem("kiff")?4:2));
  return out.slice(0,Math.max(3,n)+(isDem("kiff")?3:0));
}
// Big games get a media storm instead of a single post.
function mediaStorm(gm){
  if(!S||S.phase==="h2h"||isMP())return;const u=S.user;if(gm.h!==u&&gm.a!==u)return;const won=gm.winner===u,o=T(gm.h===u?gm.a:gm.h),ro=rankOf(o.id),riv=rivalryOf(gm.h,gm.a),big=(won&&ro<=10)||gm.bz||(gm.type==="ncaa")||(riv&&Math.random()<.6);
  const top=(S.feed||[]).find(p=>p.k===dayKey()&&!p.rep);if(top){top.rep=reactions(won?"game":"rivalWon",{});top.likes=Math.max(top.likes,clout(big?4:1))}
  if(!big)return;const me=T(u);
  post({h:"@CBBonCourtside",n:"Courtside Central",v:true,txt:won?`${me.name} ${gm.type==="ncaa"?"advance":"take down"} ${ro<=25?`No. ${ro} `:""}${o.name}. Coach ${S.coach.name||me.abbr} after the game: "${pick((DEMEANOR[dem()]||DEMEANOR.ice).q)}"`:`${o.name} handle ${me.name}. Rough night for Coach ${S.coach.name||me.abbr}.`,tag:"Trending",likes:clout(6),viral:won,rep:reactions(won?"game":"rivalWon",{})});
}

// ===================== YOUR COACH POSTS =====================
const CPOST={
  hype:{n:"Hype the fans",i:"📣",need:null,parts:[["Big night tonight!","I need EVERY seat full.","Students, this one's on you.","Our building, our rules.","Bring the noise.","Let's make it shake."],["Wear {c1}. Get loud. Get rowdy.","Doors open early. Be there.","Let's make {arena} the loudest gym in America.","Our guys feed off you.","You are the sixth man. Act like it.","Make the other bench hate coming here."],["#{ma}Nation","See you there 🏀","LET'S GO!","Bring a friend.","Free pizza to the first 500. Don't tell the AD.","🔥🔥🔥"]]},
  callout:{n:"Call out a rival coach",i:"🎯",need:"rival",parts:[["I'll say it:","Hey {oc},","Quick message for {oc}:","Since {oc} wants to talk,","Funny how {oc} got quiet.","Somebody tell {oc}"],["your team is soft and you know it.","we're coming to {oa} and we're bringing everything.","nice recruiting class. Shame you can't coach them.","your fans are already making excuses.","we've been waiting for this one all year.","those quotes are on our locker room wall now."],["See you soon.","Bring your A-game.","Mark the calendar.","No handshake needed.","Respectfully. 😤","Pressure's on you."]]},
  praise:{n:"Praise a player",i:"🙌",need:"player",parts:[["Gotta give it up for {pl}.","Can we talk about {pl}?","Nobody works harder than {pl}.","Shoutout {pl}.","{pl} is special. Period.","Proud of {pl}."],["First in the gym, last to leave.","Best teammate I've ever coached.","The country is about to find out.","He's playing like an All-American.","That kid has ice in his veins.","Future pro. Mark it down."],["💯","Keep going, young man.","We ride with you.","🐐?","The sky's the limit.","Love you, kid."]]},
  pitch:{n:"Recruiting pitch",i:"✍️",need:null,parts:[["To every recruit watching:","High schoolers, listen up.","Calling all hoopers:","If you want to win,","Want to play in March?","Looking for a home?"],["come play for {me}. Minutes are earned, not given.","we develop pros here. Ask anyone on our roster.","our crowd is crazy and our facilities are elite.","you'll play for a coach who believes in you.","we've got a spot with your name on it.","this is the place to build your legacy."],["DMs open. 📲","#Commit{ma}","Let's build something.","The door is open.","Come see it for yourself.","Your future starts here."]]},
  refs:{n:"Rip the refs",i:"🦓",need:null,parts:[["I've been coaching a long time.","I'll probably get fined for this.","I watched the film three times.","Not gonna lie,","Somebody has to say it.","Respectfully to the officials,"],["that was the worst officiated game I've ever seen.","the free-throw numbers don't add up.","we got hosed. No other word for it.","the refs need glasses. All three of them.","my guys got hammered and nobody blew a whistle.","the conference needs to look at that crew."],["Fine me. 💸","I said what I said.","Check the tape.","Unbelievable.","I'll pay it.","Somebody explain."]]},
  lap:{n:"Victory lap",i:"🏆",need:"win",parts:[["WHAT A WIN!","That's how we do it.","Big-time win.","Our guys showed up.","Tonight was special.","Statement made."],["Beat {lo} and never blinked.","Defense, toughness, heart. All night.","Proud of every single guy in that locker room.","The fans were incredible.","We're just getting started.","That's {ma} basketball."],["On to the next.","Enjoy it tonight. Back to work tomorrow.","🏀🔥","#{ma}Nation","Celebrate responsibly. 😎","Let's keep rolling."]]},
  sorry:{n:"Own the loss",i:"🤝",need:"loss",parts:[["That one's on me.","Not good enough tonight.","I let our fans down.","Tough loss.","We have to be better.","I hate losing more than anything."],["Credit to {lo}. They played harder.","I didn't have us ready. I'll fix it.","We'll learn from it and grow.","My guys gave effort. I need to give them a better plan.","We'll be back in the gym first thing tomorrow.","Our fans deserve better and they'll get it."],["Thank you for sticking with us.","We'll respond.","Keep the faith.","Back to work.","Onward.","Better days coming."]]},
  take:{n:"Drop a hot take",i:"🌶️",need:null,parts:[["Hot take:","Unpopular opinion:","I'll say what nobody will:","Here's my take, and I'm right:","Controversial, but","Unpopular, but"],["the NET rankings are a scam.","the tournament should be 128 teams.","the three-point line should move back two feet.","mid-majors are better than half the power leagues.","the dunk contest should come back to college hoops.","every arena should have a student section on all four sides.","the shot clock should be 25 seconds.","conference tournaments are better than the real tournament."],["Argue with the wall.","Fight me in the replies.","I'm not deleting this.","🌶️🌶️🌶️","You know I'm right.","Thread below. Kidding. Maybe."]]}};
const POSTS_PER_DAY=3;
function cpostLeft(){const k=dayKey()+S.season;if(!S.cpost||S.cpost.k!==k)S.cpost={k,n:0};return POSTS_PER_DAY-S.cpost.n}
function lastRes(){const u=S.user,r=[...S.results].reverse().find(g=>g.h===u||g.a===u);return r?{won:(r.h===u?r.hs:r.as)>(r.h===u?r.as:r.hs),opp:r.h===u?r.a:r.h,key:`${r.h}-${r.a}-${r.label}`}:null}
function coachPost(kind,id){
  if(isMP()||cpostLeft()<=0)return;const D=CPOST[kind];if(!D)return;const me=T(S.user),L=lastRes();
  if(D.need==="win"&&!(L&&L.won))return;if(D.need==="loss"&&!(L&&!L.won))return;
  let tgt=null,pl=null;if(D.need==="rival"){tgt=T(id!=null?id:rivalCoaches()[0]);if(!tgt)return}if(D.need==="player"){pl=PL[id]||myStar()}
  const fill=s=>s.replace(/\{oc\}/g,tgt?`Coach ${coachOf(tgt).n}`:"").replace(/\{oa\}/g,tgt?tgt.arena:"").replace(/\{pl\}/g,pl?pl.n:"").replace(/\{me\}/g,me.name).replace(/\{ma\}/g,me.abbr).replace(/\{arena\}/g,me.arena).replace(/\{c1\}/g,"the team colors").replace(/\{lo\}/g,L?T(L.opp).name:"them");
  const txt=D.parts.map(a=>fill(pick(a))).join(" ");
  const showB=isDem("kiff")?.3:isDem("show")?.12:0,r=rankOf(S.user),viral=Math.random()<.08+showB+(r<=10?.06:0)+(kind==="callout"||kind==="take"?.08:0)+(kind==="refs"?.05:0);
  const p={h:`@Coach${(S.coach.name||me.abbr).replace(/\W/g,"")}`,n:`Coach ${S.coach.name||me.abbr}`,v:true,txt,tag:viral?"🔥 Viral":"You",mine:true,likes:clout(viral?15+Math.random()*30:2),viral};
  p.rep=reactions("mine",{});
  // The target answers.
  if(tgt){addBeef(tgt,15);p.rep.unshift({h:coachHandle(tgt),n:`Coach ${coachOf(tgt).n}`,v:true,txt:coachSays(tgt,"reply"),likes:clout(.5)});S.calledOut={tid:tgt.id,season:S.season}}
  S.cpost.n++;post(p);p.rt=Math.round(p.likes*(.08+Math.random()*.1));
  // What it does
  const msg=[];
  if(kind==="hype"&&S.ss&&S.ss.team===S.user){S.ss.energy=Math.min(100,S.ss.energy+(viral?8:3));msg.push("Student section energy is up.")}
  if(kind==="praise"&&pl){if(pl.rel!=null)pl.rel=Math.min(100,pl.rel+6);msg.push(`${pl.n} loved that.`)}
  if(kind==="pitch"){S.pitch=S.pitch&&S.pitch.season===S.season?S.pitch:{season:S.season,n:0};S.pitch.n=Math.min(3,S.pitch.n+1);msg.push("Recruits noticed. Small boost on signing day.")}
  if(kind==="refs"){if(Math.random()<.4){S.job.sec=clamp(S.job.sec-1,0,100);news(`The ${CONFS[me.conf]} fined you $10,000 for criticizing officials on Courtside.`);msg.push("The conference fined you $10,000.")}else msg.push("Your fans loved it. The conference office did not.")}
  if(kind==="sorry"){S.job.sec=clamp(S.job.sec+.5,0,100);msg.push("The AD appreciated that.")}
  if(kind==="lap"&&S.ss&&S.ss.team===S.user){S.ss.energy=Math.min(100,S.ss.energy+2)}
  if(kind==="callout")msg.push(`Coach ${coachOf(tgt).n} fired back. The feud just got hotter.`);
  if(viral){wire("Viral",`Coach ${S.coach.name||me.abbr}'s post is everywhere: ${p.likes.toLocaleString("en-US")} likes and counting.`);
    post({h:pick(ANALYSTS)[0],n:"",v:true,txt:fillRx(pick(["Everybody in college basketball is talking about what {mc} just posted.","{mc} broke the internet tonight. {me} are the story of the week.","Whatever you think of {mc}, you can't stop watching."]),{}),tag:"Trending",likes:clout(8)});msg.push("It went VIRAL.")}
  S.lastPostMsg=msg.join(" ");
}
const pitchBoost=()=>S&&S.pitch&&S.pitch.season===S.season?S.pitch.n*.01:0;
function composerHTML(){
  if(isMP())return "";const left=cpostLeft(),L=lastRes(),me=T(S.user),ids=rivalCoaches(),pk=S.cpSel||"hype";
  const ok=k=>{const n=CPOST[k].need;return n==="win"?!!(L&&L.won):n==="loss"?!!(L&&!L.won):true};
  const target=pk==="callout"?`<div class="row"><span class="sub">Who?</span>${ids.map(id=>`<button class="uchip ${(+S.cpTgt===id||(S.cpTgt==null&&id===ids[0]))?"on":""}" data-act="cpTgt" data-id="${id}">Coach ${esc(coachOf(T(id)).n)} (${esc(T(id).abbr)})</button>`).join("")}</div>`
    :pk==="praise"?`<div class="row"><span class="sub">Who?</span>${me.roster.slice().sort((a,b)=>b.ovr-a.ovr).slice(0,6).map(p=>`<button class="uchip ${(+S.cpTgt===p.id||(S.cpTgt==null&&p===myStar()))?"on":""}" data-act="cpTgt" data-id="${p.id}">${esc(p.n)}</button>`).join("")}</div>`:"";
  return `<div class="panel composer" data-c="amber"><div class="row" style="justify-content:space-between"><h3>Post as Coach ${esc(S.coach.name||me.abbr)}</h3><span class="tag ${left?"":"bad"}">${left} post${left===1?"":"s"} left today</span></div>
    <div class="cpkinds">${Object.entries(CPOST).map(([k,x])=>`<button class="cpk ${pk===k?"on":""}" data-act="cpSel" data-k="${k}" ${ok(k)?"":"disabled"} aria-pressed="${pk===k}"><span>${x.i}</span>${esc(x.n)}</button>`).join("")}</div>
    ${target}<div class="row"><button class="btn" data-act="cpost" data-k="${pk}" data-id="${S.cpTgt??""}" ${left&&ok(pk)?"":"disabled"}>Post it</button>${S.lastPostMsg?`<span class="sub">${esc(S.lastPostMsg)}</span>`:""}</div></div>`;
}

// ===================== FIVE MORE COACHING TYPES =====================
Object.assign(DEMEANOR,{
  lion:{n:"Lion Tamer",i:"🦁",d:"Stares down grown men for a living. Defense or the bench.",up:"Your defense is noticeably tougher every game",down:"Your offense gets a little stiff",q:["We held them under their average. That's the job.","Defense wins. It always will.","My guys guarded like their dinner depended on it.","They didn't want to drive on us. I could see it in their eyes."],lq:["We didn't guard. Simple. We will.","Soft. I'm embarrassed.","Defense travels. Tonight it got lost at the airport."]},
  rock:{n:"Rockstar",i:"🎸",d:"Leather jacket, entrance music, jumps into the student section.",up:"Momentum swings harder in your favor and the students love you",down:"When the other team gets rolling, it snowballs too",q:["That building was ROCKING. Best crowd in America!","We fed off the energy all night. Unreal.","Encore next week. Bring a friend.","I crowd-surfed a little. Don't tell the AD."],lq:["We lost the crowd for a stretch and it cost us.","Bad gig. We'll play better next show.","The energy wasn't there. That's on me."]},
  ceo:{n:"CEO",i:"👔",d:"Runs the program like a Fortune 500 company. Has a five-year plan.",up:"About 12% more recruiting points every offseason",down:"Players feel a little less connected to you",q:["Good execution across the organization.","We're ahead of schedule on the five-year plan.","Strong quarter for the program.","Process over outcome. Tonight we got both."],lq:["One data point. The plan doesn't change.","We'll review it in Monday's staff meeting.","Disappointing result. Long-term outlook unchanged."]},
  mind:{n:"Mind Gamer",i:"🕵️",d:"Plays chess while everybody else plays checkers. Opponents hate him.",up:"Opponents shoot worse from the line in your games",down:"Your games get chippier and more technicals fly",q:["They were thinking about us all week. That's the win.","I told my guys something at halftime. I'll never tell you what.","Got in their heads. Kept it there.","Ask their point guard why he was so nervous."],lq:["They kept their composure. Credit to them.","My mind games didn't work tonight. They will next time.","Somebody outsmarted me. Doesn't happen often."]},
  dog:{n:"Underdog Whisperer",i:"🐕",d:"Built for March. Loves being counted out.",up:"Your team plays much better when it's the underdog",down:"Plays down to weaker teams when you're the favorite",q:["Nobody believed in us. Good. Keep doing that.","Everybody picked against us. Again.","We LOVE being the underdog.","Bark bark. 🐕"],lq:["We played down to them. That can't happen.","Being the favorite is hard. We'll learn.","We weren't hungry enough tonight."]}});

// ===================== HYPE METER & STORYLINES =====================
const SIGNS=["{OC} STILL USES A FLIP PHONE","{STAR}'S MOM IS HERE. SHE'S ROOTING FOR US","{OA} = OVERRATED","WE DRIVE BETTER CARS THAN {OA}","{OC}, YOUR TIE IS UGLY","MY GPA > {STAR}'S FREE THROW %","{OA} HAS A GREAT ACADEMIC... JUST KIDDING","WILL YOU MARRY ME? (NOT YOU {STAR})","{STAR} CAN'T GO LEFT","I SKIPPED CLASS FOR THIS","{SS} SAYS HI","COACH {MC} FOR PRESIDENT","{OA}'S MASCOT SMELLS","THIS SIGN IS LOUDER THAN {OA}'S CROWD","{OC} {QUIRK}","WE CAMPED OUT 3 DAYS FOR THIS","SCOREBOARD > YOUR FEELINGS","{STAR}, CALL YOUR MOM. SHE MISSES YOU","HI MOM! (WE'RE WINNING)","IT'S ALL FUN AND GAMES UNTIL {OA} SHOWS UP. (THEN IT'S STILL FUN)"];
const CHANTS=[[0,"DE-FENSE! DE-FENSE!"],[45,"AIR-BALL! AIR-BALL!"],[60,"SCORE-BOARD! SCORE-BOARD!"],[72,"O-VER-RA-TED!"],[84,"YOU CAN'T DO THAT!"],[94,"{SS}! {SS}!"]];
function chantFor(e){const X=S.ss,nm=X?X.name.replace(/^The /,"").toUpperCase():"";return CHANTS.filter(c=>e>=c[0]).map(c=>c[1].replace(/\{SS\}/g,nm))}
function signFor(gm){
  const u=S.user,o=T(gm.h===u?gm.a:gm.h),oc=coachOf(o),tr=coachTraits(o),star=o.roster.slice().sort((a,b)=>b.ovr-a.ovr)[0],X=S.ss&&S.ss.team===u?S.ss:null;
  S.signs=S.signs||{};const k=gameKey(gm)+S.season;if(S.signs[k])return S.signs[k];
  return S.signs[k]=pick(SIGNS).replace(/\{OC\}/g,`COACH ${oc.n.split(" ").pop().toUpperCase()}`).replace(/\{QUIRK\}/g,tr.quirk.toUpperCase()).replace(/\{STAR\}/g,star?star.n.split(" ").pop().toUpperCase():"THEIR STAR")
    .replace(/\{OA\}/g,o.abbr).replace(/\{SS\}/g,X?X.name.toUpperCase():"THE STUDENTS").replace(/\{MC\}/g,(S.coach.name||T(u).abbr).toUpperCase());
}
function hypeOf(gm){
  if(!S||S.phase==="h2h"||!gm)return 0;const u=S.user;if(gm.h!==u&&gm.a!==u)return 0;const o=gm.h===u?gm.a:gm.h,ru=rankOf(u),ro=rankOf(o);
  let h=18+(rivalryOf(gm.h,gm.a)?30:0)+(isRivalCoach(o)?12+beefOf(T(o))*.3:0)+(ru<=25&&ro<=25?16:ro<=25||ru<=25?7:0)+(ro<=5||ru<=5?8:0)+(isGameDay(gm)?12:0)+(gm.type==="ncaa"?22:gm.type==="ct"?10:0);
  if(gm.h===u&&!gm.neutral&&S.ss&&S.ss.team===u)h+=S.ss.energy/10;if(isDem("kiff")||isDem("rock")||isDem("show"))h+=6;
  return Math.round(clamp(h,5,100));
}
const hypeLbl=h=>h>=90?"MAXIMUM HYPE":h>=75?"Must-see TV":h>=55?"Big game":h>=35?"Buzzing":"Quiet night";
function storylines(gm){
  const u=S.user,o=gm.h===u?gm.a:gm.h,t=T(o),out=[],riv=rivalryOf(gm.h,gm.a);
  if(riv){const s=seriesOf(u,o),R=S.rivx&&S.rivx[pairKey(u,o)],a=s[u]||0,b=s[o]||0;out.push(`🔥 ${riv}. ${a+b===0?"First meeting in this dynasty.":a===b?`Series tied ${a}-${b}.`:a>b?`You lead the series ${a}-${b}.`:`You trail the series ${a}-${b}.`}`);
    if(R&&R.streak&&R.streak.n>=2)out.push(`📈 ${T(R.streak.id).name} have won ${R.streak.n} straight in this rivalry.`)}
  if(isRivalCoach(o)){const b=beefOf(t),c=coachOf(t);out.push(`🥊 Coach vs coach: you vs Coach ${c.n}. Feud level: ${BEEF_LBL[beefTier(b)]}.`)}
  const ru=rankOf(u),ro=rankOf(o);if(ru<=25&&ro<=25)out.push(`🏅 Top-25 clash: No. ${ru} vs No. ${ro}.`);else if(ro<=10)out.push(`🎯 Upset alert: a win over No. ${ro} would be the biggest of your season.`);
  const mo=(S.mo||{})[o]||0,mu=(S.mo||{})[u]||0;if(mo>=2)out.push(`⚠️ ${t.name} are red-hot coming in.`);if(mu>=2)out.push(`💪 Your team is rolling.`);if(mu<=-2)out.push(`😬 You need this one. The slide has to stop.`);
  if(isGameDay(gm))out.push("📺 College GameDay is in the building.");
  const star=t.roster.slice().sort((a,b)=>b.ovr-a.ovr)[0];if(star&&star.s.g)out.push(`👀 Watch out for ${star.n}: ${f1(star.s.pts/star.s.g)} ppg.`);
  for(const [id,oid] of [[u,o],[o,u]])for(const p of T(id).roster)if(p.ex&&p.ex.includes(oid)){out.unshift(`🔁 Revenge game: ${p.n} faces his old team, ${T(oid).name}.`);break}
  if(tvFor(gm))out.push(`📺 National TV: ${tvFor(gm).net}, ${tvFor(gm).time}.`);
  return out.slice(0,6);
}
function warOfWords(gm){
  const u=S.user,o=gm.h===u?gm.a:gm.h;if(!isRivalCoach(o)||beefOf(T(o))<25)return "";const t=T(o),c=coachOf(t);
  S.wow=S.wow||{};const k=gameKey(gm)+S.season;const W=S.wow[k]||(S.wow[k]=[coachSays(t,"pre",1),pick(["We'll answer on the court.","Cute. See you at tip-off.","Keep talking. My guys are listening.","I don't do Twitter fights. I do scoreboards."]),coachSays(t,"reply",1)]);
  return `<div class="wow"><span class="eyebrow">War of words</span>
    <div class="wq them"><b>Coach ${esc(c.n)}</b>${esc(W[0])}</div><div class="wq me"><b>Coach ${esc(coachName())}</b>${esc(W[1])}</div><div class="wq them"><b>Coach ${esc(c.n)}</b>${esc(W[2])}</div></div>`;
}
function hypeCard(gm){
  if(!gm||isMP())return "";const h=hypeOf(gm);if(h<45)return "";const u=S.user,o=T(gm.h===u?gm.a:gm.h),home=gm.h===u&&!gm.neutral,X=S.ss&&S.ss.team===u?S.ss:null;
  const ch=X?chantFor(X.energy):[];
  return `<div class="panel hype" style="--c1:${o.c1};--c2:${T(u).c1}"><div class="hype-top"><span class="eyebrow">Tonight</span><b class="hype-n">${h}</b><span class="hype-l">${esc(hypeLbl(h))}</span></div>
    <div class="hbar"><i style="width:${h}%"></i></div>
    ${trophyLine(gm)}<ul class="story">${storylines(gm).map(s=>`<li>${esc(s)}</li>`).join("")}</ul>
    ${warOfWords(gm)}
    ${home&&X?`<div class="ssplan"><span class="eyebrow">${esc(X.name)}</span><p>Sign of the night: <b class="sign">"${esc(signFor(gm))}"</b></p>${ch.length?`<p class="sub">Chants ready: ${ch.map(c=>`<span class="chant">${esc(c)}</span>`).join(" ")}</p>`:""}</div>`:""}
    ${h>=80&&home?'<p class="sub">🔊 The hype is so big your crowd gets an extra boost tonight.</p>':""}</div>`;
}

// ===================== POSTGAME PRESS CONFERENCE =====================
const OUTLETS=["Hardwood Herald","Bracket Daily","CBB Today","The Rim Report","Courtside Central","Hoops Insider"];
const PQ={win:["Coach, what was the difference tonight?","Is this the best your team has played all year?","How big is this win for your program?","What did you tell the guys after the buzzer?"],
  loss:["Coach, what went wrong out there?","Are you worried about where this team is headed?","Fans are frustrated. What do you say to them?","Was that an effort problem or a talent problem?"],
  rival:["How much did this rivalry game mean to you?","Their coach said some things this week. Any response?","What does this one do for bragging rights?"],
  upset:["Did you think your team could pull this off?","What does an upset like this do for your recruiting?","Nobody gave you a chance. How does that feel?"],
  blowL:["Coach, was that embarrassing?","How do you bounce back from a beating like that?"],
  ejected:["You got tossed tonight. Want to explain?","Was the ejection worth it?"]};
const PA={
  humble:{n:"Stay humble",i:"🙏",win:["Credit to our players. I just try not to mess it up.","Good win, but we have a long way to go.","We respect every opponent. Tonight we were a little better."],loss:["That's on me. I'll be better.","Credit to them. We'll learn from it.","Our fans deserve better and they'll get it."]},
  conf:{n:"Be confident",i:"😎",win:["Get used to it.","We're the best team in this league. I said it.","That's who we are. Everybody else is finding out."],loss:["One loss doesn't change anything. We're still coming.","Mark it down: we'll be playing in March.","I'm not worried. Not even a little."]},
  fire:{n:"Light it up",i:"🔥",win:["Tell {oc} to enjoy the bus ride home.","Their whole program talks too much. Not anymore.","{oa} wanted smoke. They got it."],loss:["The refs decided that game. Write it down.","{oa} got lucky and they know it.","Enjoy it, {oc}. We'll see you again and it won't be close."]},
  walk:{n:"Walk out",i:"🚪",win:["(Coach drops the mic, puts on sunglasses, and leaves.)","\"No questions. Scoreboard.\" (Walks out.)"],loss:["\"I'm good.\" (Walks out 40 seconds in.)","(Coach stares at the reporter for 9 seconds, then leaves.)"]}};
function pressAfter(gm){
  if(!S||S.phase==="h2h"||isMP())return;const u=S.user;if(gm.h!==u&&gm.a!==u)return;const won=gm.winner===u,o=gm.h===u?gm.a:gm.h,mg=Math.abs(gm.hs-gm.as);
  const kind=(gm.ej||[]).some(e=>e.coach&&e.tid===u)?"ejected":rivalryOf(gm.h,gm.a)||isRivalCoach(o)?"rival":won&&rankOf(o)<=15&&ovr(T(o))>ovr(T(u))?"upset":!won&&mg>=20?"blowL":won?"win":"loss";
  S.presser={k:gameKey(gm)+S.season,q:(kind!=="ejected"&&Math.random()<.75&&pressQ(GCTX))||pick(PQ[kind]),kind,won,o,outlet:pick(OUTLETS),done:null};
}
function pressAnswer(tone){
  const P=S.presser;if(!P||P.done)return;const A=PA[tone],o=T(P.o),oc=coachOf(o),me=T(S.user);
  const q=pick(P.won?A.win:A.loss).replace(/\{oc\}/g,`Coach ${oc.n}`).replace(/\{oa\}/g,o.name);P.done={tone,q};
  const viral=Math.random()<({humble:.04,conf:.15,fire:.32,walk:.55}[tone])+(isDem("kiff")?.25:0);
  const head=tone==="walk"?`Coach ${coachName()} walks out of ${P.won?"a victory":"his"} press conference`:tone==="fire"?`Coach ${coachName()} goes nuclear on ${o.name}`:tone==="conf"?`Coach ${coachName()}: "${q.replace(/[.!]+$/,"")}"`:`Coach ${coachName()} keeps it classy`;
  const p={h:"@"+P.outlet.replace(/\W/g,""),n:P.outlet,v:true,txt:`${head}${head.endsWith('"')?"":"."} Asked "${P.q}" he said: ${tone==="walk"?q:`"${q}"`}`,tag:viral?"🔥 Viral":"Press",likes:clout(viral?20+Math.random()*30:3),viral};
  p.rep=reactions(tone==="humble"?"mine":"mine",{});
  if((tone==="fire"||tone==="walk")&&isRivalCoach(o.id)){addBeef(o,tone==="fire"?12:6);p.rep.unshift({h:coachHandle(o),n:`Coach ${oc.n}`,v:true,txt:coachSays(o,"reply",1)})}
  post(p);const msg=[];
  if(tone==="humble"){S.job.sec=clamp(S.job.sec+.4,0,100);for(const x of me.roster)if(x.rel!=null)x.rel=Math.min(100,x.rel+1);msg.push("The AD and your locker room liked that.")}
  if(tone==="conf"&&S.ss&&S.ss.team===S.user){S.ss.energy=Math.min(100,S.ss.energy+3);msg.push("Your students are fired up.")}
  if(tone==="fire"){if(S.ss&&S.ss.team===S.user)S.ss.energy=Math.min(100,S.ss.energy+4);msg.push(isRivalCoach(o.id)?`Coach ${oc.n} is furious.`:"Bulletin-board material for the next opponent.")}
  if(tone==="walk"){S.job.sec=clamp(S.job.sec-.6,0,100);msg.push("It's already a meme.")}
  if(viral){wire("Viral",`${head}. The clip has ${fmtK(p.likes)} likes.`);msg.push("The clip went VIRAL.")}
  P.msg=msg.join(" ");
}
function pressCard(){
  const P=S.presser;if(!P||isMP())return "";if(P.done&&P.shown>=2)return "";if(P.done)P.shown=(P.shown||0)+1;
  return `<div class="panel press" data-c="amber"><div class="row" style="justify-content:space-between"><h3>🎙️ Postgame press conference</h3><span class="tag">${esc(P.outlet)}</span></div>
    <p class="pq">"${esc(P.q)}"</p>
    ${P.done?`<p><b>You:</b> ${esc(P.done.q)}</p>${P.msg?`<p class="sub">${esc(P.msg)}</p>`:""}`:`<div class="pans">${Object.entries(PA).map(([k,x])=>`<button class="cpk" data-act="press" data-k="${k}"><span>${x.i}</span>${esc(x.n)}</button>`).join("")}</div>`}</div>`;
}

// ===================== RIVALRY HISTORY =====================
function rivxNote(gm){
  if(!rivalryOf(gm.h,gm.a))return;S.rivx=S.rivx||{};const k=pairKey(gm.h,gm.a),R=S.rivx[k]||(S.rivx[k]={streak:null,big:null,games:0});R.games++;
  R.streak=R.streak&&R.streak.id===gm.winner?{id:gm.winner,n:R.streak.n+1}:{id:gm.winner,n:1};const mg=Math.abs(gm.hs-gm.as);
  if(!R.big||mg>R.big.mg)R.big={mg,w:gm.winner,season:S.season,hs:gm.hs,as:gm.as};
  const u=S.user;if(gm.h!==u&&gm.a!==u||S.phase==="h2h")return;const won=gm.winner===u,o=T(gm.h===u?gm.a:gm.h),me=T(u);
  if(won){if(S.ss&&S.ss.team===u)S.ss.energy=Math.min(100,S.ss.energy+5);news(`Bragging rights: ${me.name} beat ${o.name} in ${rivalryOf(gm.h,gm.a)}. ${R.streak.n>=2?`That's ${R.streak.n} straight.`:""}`);
    post({h:`@${me.abbr}Nation`,n:`${me.name} Nation`,txt:pick([`${rivalryOf(gm.h,gm.a).toUpperCase()} BELONGS TO US 🏆`,`${o.abbr} fans, how's the view from down there? 😂`,`BRAGGING RIGHTS SECURED. ${R.streak.n>=2?`${R.streak.n} IN A ROW.`:""}`,`The ${o.name} group chat is SILENT right now 🤫`]),tag:"Rivalry",likes:clout(5),rep:reactions("mine",{})})}
  else post({h:`@${o.abbr}Nation`,n:`${o.name} Nation`,txt:pick([`${me.abbr} fans real quiet tonight 🤫`,`Owned. Again. ${R.streak.n>=2?`${R.streak.n} straight. `:""}🏆`,`Tell ${me.name} to try again next year 😂`]),tag:"Rivalry",likes:clout(3),rep:reactions("rivalWon",{})});
}
function rivalryHub(){
  const u=S.user,me=T(u),rows=RIVALS.filter(r=>r[0]===me.abbr||r[1]===me.abbr).map(r=>{const o=idOf(r[0]===me.abbr?r[1]:r[0]);return o<0?null:{o,name:r[2]}}).filter(Boolean);
  if(!rows.length)return "";
  return `<div class="panel" data-c="amber"><h3>Rivalries</h3><div class="rcards">${rows.map(({o,name})=>{const s=seriesOf(u,o),R=(S.rivx||{})[pairKey(u,o)],L=s.last,t=T(o);
    return `<div class="rcard" style="--c1:${t.c1}"><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><b>${esc(name)}</b>${badge(t)}</div><span class="sub">🏆 ${esc(trophyName(name))}${trophyHolder(name)?` · held by ${esc(T(trophyHolder(name).h).abbr)}`:""}</span>
      <span class="num" style="font-size:22px">${s[u]||0}-${s[o]||0}</span><span class="sub">Series vs ${esc(t.name)}</span>
      ${R&&R.streak?`<span class="sub">Streak: ${esc(T(R.streak.id).abbr)} ${R.streak.n}</span>`:""}${R&&R.big?`<span class="sub">Biggest win: ${esc(T(R.big.w).abbr)} by ${R.big.mg} (${seasonLabel(R.big.season)})</span>`:""}
      ${L?`<span class="sub">Last: ${esc(T(L.w).abbr)} ${Math.max(L.hs,L.as)}-${Math.min(L.hs,L.as)}</span>`:'<span class="sub">No meetings yet</span>'}</div>`}).join("")}</div></div>`;
}

// ===================== STUDENT SECTION: COURT STORMS, CHANTS, PREGAME POSTS =====================
function stormCheck(gm){const u=S.user;if(S.phase==="h2h"||gm.h!==u||gm.neutral||gm.winner!==u)return false;const o=gm.a,ro=rankOf(o);return ro<=12||(rivalryOf(gm.h,gm.a)&&hypeOf(gm)>=85)||(isRivalCoach(o)&&beefOf(T(o))>=60)}
function stormAfter(gm){
  if(!stormCheck(gm))return;const me=T(S.user),o=T(gm.a),X=S.ss&&S.ss.team===S.user?S.ss:null;S.storms=(S.storms||0)+1;
  if(X)X.energy=Math.min(100,X.energy+10);
  news(`🏃 COURT STORM! ${X?X.name:"The students"} poured onto the floor after the win over ${o.name}.${gm.type==="reg"&&o.conf===me.conf?` The ${CONFS[me.conf]} fined the school $25,000. Worth it.`:""}`);
  wire("Court storm",`${me.name} fans storm the court after beating ${rankOf(o.id)<=25?`No. ${rankOf(o.id)} `:""}${o.name}.`);
  post({h:`@${me.abbr}Students`,n:X?X.name:`${me.name} Students`,txt:pick(["WE ARE ON THE COURT RIGHT NOW 🏃‍♂️🏃‍♀️🏃","I lost a shoe. I don't care. BEST NIGHT OF MY LIFE","Somebody is crowd-surfing on the scorer's table 😭","STORM THE COURT!!! (we already did)"]),tag:"🔥 Court storm",viral:true,likes:clout(30),rep:reactions("mine",{})});
  post({h:pick(ANALYSTS)[0],n:"",v:true,txt:`Scenes at ${me.arena}. That's what college basketball is about.`,tag:"Trending",likes:clout(8)});
}
// Live games only: the students chant when the moment's right.
function chantStep(W){
  const g=W.g;if(S.phase==="h2h"||W.kind!=="user"||g.home!==S.user||g.neutral||!S.ss||S.ss.team!==S.user||g.over)return;W.ct=(W.ct||0)+1;
  if(W.ct%22!==0)return;const C=chantFor(S.ss.energy);if(!C.length)return;const lead=g.score[g.home]-g.score[g.away];
  const c=lead>=12&&C.includes("SCORE-BOARD! SCORE-BOARD!")?"SCORE-BOARD! SCORE-BOARD!":pick(C);say(g,`${S.ss.name}: "${c}"`,Math.random()<.4);
}
function stormBanner(W){const g=W.g;if(!g.over||W.stormed||W.kind!=="user")return;const gm={h:g.home,a:g.away,neutral:g.neutral,winner:g.score[g.home]>g.score[g.away]?g.home:g.away,type:g.type};
  if(stormCheck(gm)){W.stormed=true;W.banner=`🏃 THE STUDENTS ARE STORMING THE COURT! ${S.ss&&S.ss.team===S.user?S.ss.name:""}`.trim()}}
function studentPregame(){
  const gm=userGame();if(!gm||S.phase==="h2h"||isMP()||gm.h!==S.user||gm.neutral||!S.ss||S.ss.team!==S.user)return;const h=hypeOf(gm);if(h<50)return;
  S.spre=S.spre||{};const k=gameKey(gm)+S.season;if(S.spre[k])return;S.spre[k]=1;const X=S.ss,o=T(gm.a);
  post({h:`@${T(S.user).abbr}Students`,n:X.name,txt:`${pick(["GAME DAY.","IT'S TIME.","TONIGHT.","LINE STARTS AT NOON."])} ${o.name} comes to town. ${X.theme[gameKey(gm)]?`${THEMES.find(x=>x[0]===X.theme[gameKey(gm)])[1].toUpperCase()}. `:""}Sign of the night: "${signFor(gm)}" 📣`,tag:"Students",likes:clout(2)});
}

// ===================== BREAKING NEWS TICKER =====================
function breakingTicker(){
  if(!S||isMP())return "";const W=(S.wire||[]).slice(0,6).map(w=>`<span><b>${esc(w.tag)}</b> ${esc(w.text)}</span>`),V=(S.feed||[]).filter(p=>p.viral).slice(0,2).map(p=>`<span><b>Viral</b> ${esc(p.n||p.h)}: ${esc(p.txt.slice(0,90))}</span>`);
  const items=[...V,...W];if(!items.length)return "";
  return `<div class="bticker" aria-label="Breaking news"><span class="blbl">Breaking</span><div class="btrack"><div class="bmove">${items.join("")}${items.join("")}</div></div></div>`;
}
function handshake(gm){if(!S||S.phase==="h2h")return;const u=S.user;if(gm.h!==u&&gm.a!==u)return;const o=gm.h===u?gm.a:gm.h;if(!isRivalCoach(o))return;const t=T(o),b=beefOf(t),c=coachOf(t);
  if(b>=60){news(`Coach ${c.n} skipped the handshake line after the game.`);post({h:pick(ANALYSTS)[0],n:"",v:true,txt:`No handshake between Coach ${coachName()} and Coach ${c.n}. This feud is REAL.`,tag:"Feud",likes:clout(6),rep:reactions("game",{})})}
  const was=S.beefLast&&S.beefLast[c.n]||0;S.beefLast=S.beefLast||{};S.beefLast[c.n]=b;if(beefTier(b)>beefTier(was))wire("Feud alert",`Coach ${coachName()} vs Coach ${c.n} is now ${BEEF_LBL[beefTier(b)].toLowerCase()}.`);
}

// ===================== GAME-AWARE MEDIA =====================
// After each of your games we build a short "game report" from the box score, and every fan,
// analyst, coach, player and reporter reacts to what actually happened in it.
let GCTX=null;
function gameCtx(gm){
  const L=S.lastGame,u=S.user;if(!L||L.home!==gm.h||L.away!==gm.a||(gm.h!==u&&gm.a!==u))return null;
  const o=gm.h===u?gm.a:gm.h,me=T(u),op=T(o),won=gm.winner===u,ms=L.score[u],os=L.score[o];
  const side=id=>T(id).roster.filter(p=>L.box[p.id]&&L.box[p.id].min>0).map(p=>({p,b:L.box[p.id]}));
  const mine=side(u),theirs=side(o),best=a=>a.slice().sort((x,y)=>gameScore(y.b)-gameScore(x.b))[0]||null;
  const tu=L.tstat[u],to=L.tstat[o],pc=(m,a)=>a?Math.round(m/a*100):0;
  const R=S.results.filter(r=>r.h===u||r.a===u);let streak=0;const lw=won;for(let i=R.length-1;i>=0;i--){const r=R[i],w=(r.h===u?r.hs:r.as)>(r.h===u?r.as:r.hs);if(w===lw)streak++;else break}
  const top=best(mine),otop=best(theirs),hot=mine.filter(x=>x.b.tpm>=5).sort((a,b)=>b.b.tpm-a.b.tpm)[0]||null,ohot=theirs.filter(x=>x.b.tpm>=5).sort((a,b)=>b.b.tpm-a.b.tpm)[0]||null;
  const cold=mine.filter(x=>x.b.fga>=11&&x.b.fgm/x.b.fga<.32).sort((a,b)=>a.b.fgm/a.b.fga-b.b.fgm/b.b.fga)[0]||null;
  const dd=mine.find(x=>x.b.pts>=10&&x.b.orb+x.b.drb>=10)||null,fresh=mine.filter(x=>x.p.yr===0&&x.b.pts>=15).sort((a,b)=>b.b.pts-a.b.pts)[0]||null;
  const bzp=gm.bz&&PL[gm.bz.pid]?PL[gm.bz.pid]:null;
  return {gm,u,o,me,op,won,ms,os,mg:Math.abs(ms-os),ot:L.ot||0,top,otop,hot,ohot,cold,dd,fresh,lc:L.lc||0,
    fg:pc(tu.fgm,tu.fga),ofg:pc(to.fgm,to.fga),tpm:tu.tpm,tpa:tu.tpa,otpm:to.tpm,otpa:to.tpa,tov:tu.to,otov:to.to,reb:tu.reb,oreb:to.reb,ftm:tu.ftm,fta:tu.fta,ofta:to.fta,
    used:new Set(),cb:won?L.lead[o]||0:0,blown:won?0:L.lead[u]||0,bz:gm.bz&&gm.bz.tid===u?bzp:null,bzL:gm.bz&&gm.bz.tid===o?bzp:null,streak,rec:recStr(u),
    ro:rankOf(o),ru:rankOf(u),riv:rivalryOf(gm.h,gm.a),home:gm.h===u&&!gm.neutral,type:gm.type,label:gm.label,netO:netOf(o),netU:netOf(u)};
}
const nm=x=>x?x.p.n:"";const ln=x=>x?boxLine(x.b):"";const sl=x=>x?`${x.b.fgm}-${x.b.fga}`:"";
// Weighted picks: each line has a condition and a weight. The most relevant things get said first.
function choose(cands,n){const used=GCTX&&GCTX.used,C=cands.filter(c=>c[0]).map(c=>({w:c[1]*(.6+Math.random()*.8),t:c[2]}));C.sort((a,b)=>b.w-a.w);const out=[];for(const c of C){if(out.length>=n)break;const t=typeof c.t==="function"?c.t():c.t;if(!t||out.includes(t)||(used&&used.has(t)))continue;out.push(t);if(used)used.add(t)}return out}
function myFanLines(c,n){const P=c.top,me=c.me,op=c.op;return choose(c.won?[
  [c.bz,10,()=>`${c.bz.n} AT THE BUZZER!!! I'M SCREAMING 😱`],[c.ro<=10,8,`WE JUST BEAT No. ${c.ro} ${op.name.toUpperCase()}!!! 🏃‍♂️🏃‍♀️`],[c.cb>=10,8,`Down ${c.cb} and we came ALL the way back?! NEVER LEAVE EARLY 😤`],
  [c.ot,7,`${c.ot>1?c.ot+" OVERTIMES":"OVERTIME"}. My heart can't take this team 😭❤️`],[c.riv,7,`${c.riv} belongs to US. ${op.abbr} fans, log off 🤫`],
  [P&&P.b.pts>=25,6,()=>`${nm(P)}: ${ln(P)}. HIM. 🔥`],[c.hot,6,()=>`${nm(c.hot)} hit ${c.hot.b.tpm} threes tonight 🎯 somebody guard him (nobody can)`],
  [c.mg>=20,5,`${c.ms}-${c.os}. That wasn't a game, that was a public service announcement 💀`],[c.ofg<=38,5,`Held ${op.abbr} to ${c.ofg}% shooting. DEFENSE TRAVELS 🔒`],
  [c.reb-c.oreb>=10,4,`Won the glass ${c.reb}-${c.oreb}. Bully ball 💪`],[c.otov>=16,4,`Forced ${c.otov} turnovers. ${op.abbr} looked scared of the ball 😂`],
  [c.streak>=3,5,`That's ${c.streak} straight. ${c.rec}. Don't wake me up 🔥`],[c.fresh,4,()=>`Freshman ${nm(c.fresh)} with ${c.fresh.b.pts}. Going to be a problem for YEARS 👀`],
  [c.dd,4,()=>`${nm(c.dd)} double-double (${c.dd.b.pts} & ${c.dd.b.orb+c.dd.b.drb}). Monster.`],[c.mg<=3&&!c.ot,4,`Won by ${c.mg}. Stressful. Worth it. 😮‍💨`],
  [true,1,`Another W. ${c.rec} and climbing 📈`],[P,2,()=>`${nm(P)} was the best player on the floor. Not close.`]]
 :[[c.bzL,10,()=>`Lost at the buzzer. I need to lie down 🫠`],[c.blown>=10,8,`We were UP ${c.blown}. How do you blow that?!`],[c.otop&&c.otop.b.pts>=25,7,()=>`How did NOBODY guard ${nm(c.otop)}?? ${c.otop.b.pts} points?!`],
  [c.tov>=15,7,`${c.tov} turnovers. ${c.tov}. I can't watch this 😩`],[c.tpa>=15&&c.tpm/c.tpa<.26,6,`${c.tpm}-for-${c.tpa} from three. Maybe stop shooting them 🙃`],
  [c.fta-c.ftm>=7,6,`Missed ${c.fta-c.ftm} free throws and lost by ${c.mg}. Do the math.`],[c.cold,5,()=>`${nm(c.cold)} went ${sl(c.cold)} from the field. Rough night, big fella.`],
  [c.oreb-c.reb>=10,5,`Outrebounded by ${c.oreb-c.reb}. Box out. I am BEGGING.`],[c.mg>=20,6,`${c.ms}-${c.os}. Turning my phone off for a week.`],
  [c.mg<=3,5,`Lost by ${c.mg}. Pain. Actual physical pain.`],[c.riv,6,`Losing ${c.riv} is the worst feeling in sports.`],[c.streak>=3,5,`${c.streak} straight losses. Somebody do something.`],
  [c.ot,4,`Lost in ${c.ot>1?c.ot+"OT":"OT"}. Of course we did.`],[true,1,`${c.rec}. We have to be better.`]],n)}
function oppFanLines(c,n){const op=c.op,me=c.me;return choose(!c.won?[
  [c.otop,7,()=>`${nm(c.otop)} ate tonight 🍽️ ${ln(c.otop)}`],[c.ru<=25,6,`${me.abbr} came in ranked and left humbled 😂`],[c.blown>=10,6,`${me.abbr} blew a ${c.blown}-point lead lmaooo`],
  [c.tov>=15,5,`${me.abbr} turned it over ${c.tov} times. Thank you for your service 🫡`],[c.riv,7,`${c.riv} is OURS. ${me.abbr} fans real quiet 🤫`],[true,2,`Easy work vs ${me.name}.`]]
 :[[c.top,5,()=>`${nm(c.top)} got lucky. ${sl(c.top)} shooting won't last.`],[c.fta-c.ofta>=8,7,`${me.abbr} shot ${c.fta} free throws to our ${c.ofta}. Rigged. 🦓`],[c.riv,6,`We'll see ${me.abbr} again. ${c.riv} isn't over.`],
  [c.mg<=3,5,`Lost by ${c.mg} to ${me.name}. One stop. ONE.`],[c.cb>=10,6,`We were up ${c.cb} on ${me.name}. I'm going to be sick.`],[true,2,`Overrated team got a lucky win.`]],n)}
function analystLines(c,n){const W=c.won?c.me:c.op,Lz=c.won?c.op:c.me,ws=Math.max(c.ms,c.os),ls=Math.min(c.ms,c.os),key=c.won?c.top:c.otop;
  return choose([
  [true,5,`${W.name} ${ws}, ${Lz.name} ${ls}${c.ot?` (${c.ot>1?c.ot:""}OT)`:""}. ${key?`${nm(key)}: ${ln(key)}.`:""} ${c.won?`${c.me.abbr} shot ${c.fg}%`:`${c.op.abbr} shot ${c.ofg}%`}${c.won&&c.otov>=14?` and forced ${c.otov} turnovers`:c.won&&c.tpm>=10?` with ${c.tpm} threes`:""}.`],
  [c.won&&c.ro<=25,7,`That's a résumé-defining win for ${c.me.name}. A Quad 1 win over No. ${c.ro} will matter in March.`],
  [!c.won&&c.netO>150,7,`Ugly loss for ${c.me.name}. ${c.op.name} are NET No. ${c.netO}. That's a Quad 4 loss and it will follow them to Selection Sunday.`],
  [c.netU>=35&&c.netU<=60&&S.phase==="regular"&&S.day>=15,6,`Bubble watch: ${c.me.name} sit at NET No. ${c.netU}. ${c.won?"That win helps.":"They can't afford many more of those."}`],
  [c.top&&c.top.p.s.g>=8&&c.top.p.s.pts/c.top.p.s.g>=20,5,()=>`${nm(c.top)} is now averaging ${f1(c.top.p.s.pts/c.top.p.s.g)} a game. That's an All-American pace.`],
  [c.cb>=12,6,`${c.me.name} trailed by ${c.cb} and won. That's the biggest comeback I've seen from them this year.`],[c.lc>=10,4,`${c.lc} lead changes in ${c.me.abbr}-${c.op.abbr}. Game of the week candidate.`],
  [c.reb-c.oreb>=12||c.oreb-c.reb>=12,4,`The glass told the story: ${c.won?c.me.abbr:c.op.abbr} won the boards ${Math.max(c.reb,c.oreb)}-${Math.min(c.reb,c.oreb)}.`],
  [c.streak>=4,5,c.won?`${c.me.name} have won ${c.streak} straight. They're playing as well as anyone right now.`:`${c.me.name} have dropped ${c.streak} in a row. Something has to change.`]],n)}
// What the coaches say about this game (added to their postgame quotes).
function coachCtxLine(c,mine){
  if(!c)return "";const me=mine;const won=mine?c.won:!c.won,topM=mine?c.top:c.otop,topT=mine?c.otop:c.top,tov=mine?c.tov:c.otov,otov=mine?c.otov:c.tov,reb=mine?c.reb:c.oreb,oreb=mine?c.oreb:c.reb,fg=mine?c.fg:c.ofg,ft=mine?[c.ftm,c.fta]:null,cb=c.cb,bl=c.blown;
  return choose(won?[[topM&&topM.b.pts>=20,6,()=>`${nm(topM)} was special. ${topM.b.pts} points.`],[otov>=15,5,`We forced ${otov} turnovers. That's our identity.`],[me&&cb>=10||!me&&bl>=10,6,me?`Down ${cb}, my guys never blinked.`:`We were down ${bl}. Never quit.`],
    [reb-oreb>=8,4,`We won the glass by ${reb-oreb}. That's effort.`],[fg>=52,4,`We shot ${fg}% from the field. When we share it like that, we're tough to guard.`],[true,1,"Good team win."]]
   :[[tov>=14,6,`${tov} turnovers. You can't win like that.`],[topT&&topT.b.pts>=22,6,()=>`${nm(topT)} hurt us. ${topT.b.pts} points. Credit to him.`],[me&&bl>=10||!me&&cb>=10,6,`We had a ${me?bl:cb}-point lead. That's on me.`],
    [oreb-reb>=8,5,`They outrebounded us by ${oreb-reb}.`],[ft&&ft[1]-ft[0]>=7,5,ft?`Free throws: ${ft[0]}-of-${ft[1]}. That's the game.`:""],[fg<=38,5,`We shot ${fg}%. We'll have to make shots.`],[true,1,"We'll learn from it."]],1)[0]||"";
}
function pressQ(c){
  if(!c)return null;const q=choose([[c.top&&c.top.b.pts>=25,6,()=>`${nm(c.top)} had ${c.top.b.pts} tonight. Where does he rank in this league?`],[c.tov>=15,7,`You turned it over ${c.tov} times. What happened?`],
    [c.cb>=10,8,`You were down ${c.cb}. What changed?`],[c.blown>=10,8,`You led by ${c.blown}. How did that get away?`],[c.otop&&c.otop.b.pts>=25,6,()=>`${nm(c.otop)} scored ${c.otop.b.pts} on you. Is there any answer for him?`],
    [c.tpa>=15&&c.tpm/c.tpa<.26,5,`Your team went ${c.tpm}-of-${c.tpa} from three. Do you keep shooting them?`],[c.won&&c.streak>=4,5,`That's ${c.streak} straight. What's clicking right now?`],[!c.won&&c.streak>=3,6,`That's ${c.streak} losses in a row. Is this team in trouble?`],
    [c.ot,5,`Overtime${c.ot>1?" again, twice":""}. What did you tell them before the extra period?`],[c.bz,8,`Walk us through that buzzer-beater from ${c.bz?c.bz.n:""}.`],[c.fresh,4,()=>`Your freshman ${nm(c.fresh)} had ${c.fresh.b.pts}. How good can he be?`],
    [c.won&&c.ro<=15,6,`How big is a win over No. ${c.ro} for your résumé?`]],1);return q[0]||null;
}
// Context-aware replies under posts.
function ctxReplies(c,kind,n){
  const out=[],fan=`@${c.me.abbr}Nation`,ofan=`@${c.op.abbr}Nation`,pos=kind!=="rivalWon";
  const mine=myFanLines(c,2),theirs=oppFanLines(c,1),an=analystLines(c,1);
  if(pos&&mine[0])out.push({h:fan,n:`${c.me.name} Nation`,txt:mine[0]});if(theirs[0])out.push({h:ofan,n:`${c.op.name} Nation`,txt:theirs[0]});
  if(Math.random()<.6&&an[0])out.push({h:pick(ANALYSTS)[0],n:"",v:true,txt:an[0]});if(!pos&&mine[1])out.push({h:pick(RFAN),n:"",txt:mine[1]});
  if(c.lc>=8&&Math.random()<.5)out.push({h:pick(RFAN),n:"",txt:`${c.ms}-${c.os} with ${c.lc} lead changes. Game of the year candidate 🍿`});
  out.push(...fanReplies(c,kind,2+Math.floor(Math.random()*3)));
  return out.slice(0,(n||3)+3);
}

// ===== Replacements for the generic postgame posts =====
function feedAfter(gm){
  if(!S||S.phase==="h2h")return;const c=GCTX;if(!c)return;const me=c.me,fan=`@${me.abbr}Nation`;
  const M=myFanLines(c,3);if(M[0])post({h:fan,n:`${me.name} Nation`,txt:M[0],likes:clout(c.won?2:1),rep:ctxReplies(c,c.won?"mine":"rivalWon",3)});
  if(M[1])post({h:pick(RFAN),n:"",txt:M[1]});
  const O=oppFanLines(c,1);if(O[0]&&Math.random()<.7)post({h:`@${c.op.abbr}Nation`,n:`${c.op.name} Nation`,txt:O[0]});
  // The box-score star speaks.
  const st=c.won?c.top:null;if(st&&gameScore(st.b)>=12&&Math.random()<.7)post({h:`@${st.p.n.split(" ")[0]}${st.p.no}`,n:st.p.n,txt:pick([`${st.b.pts} and a W. On to the next 🙏`,`Team win. ${c.me.abbr} ALL DAY 💯`,`Locked in 🔒 ${c.ms}-${c.os}`,`Couldn't do it without my brothers. ${st.b.ast>=5?`(But the ${st.b.ast} assists were me 😏)`:""}`]).trim()});
  // Analyst recap.
  const A=analystLines(c,2);if(A[0])post({h:pick(ANALYSTS)[0],n:"",v:true,txt:A[0],tag:"Recap",likes:clout(1.5),rep:Math.random()<.6?ctxReplies(c,"game",2):undefined});if(A[1]&&Math.random()<.6)post({h:pick(ANALYSTS)[0],n:"",v:true,txt:A[1],likes:clout(1)});
  // The other coach talks too (rivals get their own, bigger post).
  if(!isRivalCoach(c.o)&&Math.random()<.65){const t=c.op,oc=coachOf(t);post({h:"@"+pick(OUTLETS).replace(/\W/g,""),n:pick(OUTLETS),v:true,txt:`Coach ${oc.n} (${t.abbr}) after the ${c.won?"loss":"win"}: "${`${coachSays(t,c.won?"lost":"won")} ${coachCtxLine(c,false)}`.trim()}"`,tag:"Postgame",likes:clout(1)})}
  if(gm.bz&&c.won)post({h:fan,n:`${me.name} Nation`,txt:`I'M NOT OKAY. ${c.bz?c.bz.n.toUpperCase():"AT THE BUZZER"}. 😱😱😱`,viral:true,likes:clout(15)});
  if(S.feed.length>90)S.feed.length=90;
}

// ===================== COURTSIDE 2.0 =====================
// Your coach profile (followers, fan approval), filters, trending topics, likes/reposts/replies,
// fan polls, box score cards, live posts during your games, and a new-posts badge.
function prof(){if(!S.prof)S.prof={followers:Math.round(2000+T(S.user).pres*9000+Math.random()*3000),following:Math.round(120+Math.random()*300),posts:0,sent:62};return S.prof}
const SENT=[[80,"Beloved","good"],[62,"Liked","good"],[45,"Mixed",""],[30,"Restless","bad"],[0,"Toxic","bad"]];
const sentLbl=v=>SENT.find(x=>v>=x[0]);
function growFollowers(p){const P=prof();if(p.mine){P.posts++;P.followers+=Math.round((p.likes||0)*(p.viral?.06:.02))}}
// Followers help a little on the recruiting trail.
const folBoost=()=>S&&S.prof?clamp(Math.log10(Math.max(1,S.prof.followers/20000))*.012,0,.025):0;
function courtAfter(gm){
  if(!S||S.phase==="h2h"||isMP())return;const u=S.user;if(gm.h!==u&&gm.a!==u)return;const P=prof(),won=gm.winner===u,c=GCTX;
  P.sent=clamp(P.sent+(won?3:-4)+(c&&c.riv?(won?3:-3):0)+(c&&c.ro<=10&&won?3:0)+(c&&!won&&c.netO>150?-4:0),5,98);
  P.followers=Math.max(500,Math.round(P.followers*(won?1.006:.998)+(c&&c.ro<=10&&won?1500:0)));
  // Resolve tonight's poll.
  const poll=(S.feed||[]).find(p=>p.poll&&p.poll.key===gameKey(gm)+S.season&&!p.poll.final);if(poll){const right=poll.poll.opts.findIndex(o=>o.id===gm.winner);poll.poll.final=right;
    const fav=poll.poll.opts.slice().sort((a,b)=>b.v-a.v)[0];post({h:"@CBBonCourtside",n:"Courtside Central",v:true,txt:`Poll result: ${fav.id===gm.winner?`${Math.round(fav.v)}% of you called it.`:`Only ${Math.round(poll.poll.opts[right].v)}% picked ${T(gm.winner).name}. Upset city.`} ${T(gm.winner).name} win ${Math.max(gm.hs,gm.as)}-${Math.min(gm.hs,gm.as)}.`,tag:"Poll",likes:clout(1)})}
  // Box score card on the recap.
  const rc=(S.feed||[]).find(p=>p.tag==="Recap"&&!p.card&&p.k===dayKey());if(rc&&c)rc.card={a:T(gm.a).abbr,as:gm.as,h:T(gm.h).abbr,hs:gm.hs,ac:T(gm.a).c1,hc:T(gm.h).c1,ot:c.ot,top:c.top?`${c.me.abbr}: ${c.top.p.n} ${c.top.b.pts} pts, ${c.top.b.orb+c.top.b.drb} reb, ${c.top.b.ast} ast`:"",otop:c.otop?`${c.op.abbr}: ${c.otop.p.n} ${c.otop.b.pts} pts, ${c.otop.b.orb+c.otop.b.drb} reb, ${c.otop.b.ast} ast`:""};
}
function pollPregame(){
  const gm=userGame();if(!gm||S.phase==="h2h"||isMP())return;const key=gameKey(gm)+S.season;if((S.feed||[]).some(p=>p.poll&&p.poll.key===key))return;
  const pH=winProb(gm.h,gm.a,gm.neutral),bias=(Math.random()-.5)*16+(gm.h===S.user?4:-4);let vh=clamp(pH*100+bias,8,92);
  post({h:"@CBBonCourtside",n:"Courtside Central",v:true,txt:`Who wins ${T(gm.a).abbr} ${gm.neutral?"vs":"at"} ${T(gm.h).abbr}?`,tag:"Poll",likes:clout(.8),
    poll:{key,opts:[{id:gm.a,t:T(gm.a).name,v:100-vh},{id:gm.h,t:T(gm.h).name,v:vh}],votes:Math.round(800+clout(.3)),mine:null,final:null}});
}
function pollVote(id,o){const p=(S.feed||[]).find(x=>x.id===id);if(!p||!p.poll||p.poll.mine!=null||p.poll.final!=null)return;const P=p.poll,n=P.votes;P.opts.forEach((x,i)=>{x.v=(x.v*n+(i===o?100:0))/(n+1)});P.votes++;P.mine=o}

// ===== Live posts while you watch your game =====
const LIVE_UP=["LET'S GOOOO 🔥","WHAT. A. PLAY. 🤯","Somebody call the fire department 🚒","He's cooking 🧑‍🍳","THE BUILDING IS SHAKING","Put that on the jumbotron 📺","I just spilled my nachos 😭"];
const LIVE_DN=["No no no no no 😩","Timeout. PLEASE.","Somebody guard him!!!","I can't watch 🙈","Ref, you're killing us 🦓","Wake up!!!"];
function liveStep(W,bf){
  if(S.phase==="h2h"||W.kind!=="user")return;const g=W.g,u=S.user;W.lv=W.lv||[];
  if(W.banner&&W.banner!==W.lb&&/Intentional foul|foul to stop|dribble out|Halftime:|End of/.test(W.banner))W.lb=W.banner;
  if(W.banner&&W.banner!==W.lb){W.lb=W.banner;const dU=g.score[u]-bf.u,dO=g.score[opp(g,u)]-bf.o,me=T(u);
    // Who made the play? The first player named in the call.
    const b=W.banner;let side=0,at=1e9;for(const [id,sg] of [[u,1],[opp(g,u),-1]])for(const p of T(id).roster){const k=b.indexOf(p.n);if(k>=0&&k<at){at=k;side=sg}}
    if(!side)side=dU>dO?1:dO>dU?-1:0;const neg=/misses|makes 0|turnover|FOULED OUT|EJECTED|TECHNICAL|violation|strips|steal/i.test(b)&&!/BLOCKS/.test(b),good=side===1?!neg:side===-1?neg:false;
    const h=good?`@${me.abbr}Nation`:pick(RFAN);W.lv.unshift({h,n:good?`${me.name} Nation`:"",txt:`${pick(side===0?["Wild sequence 👀","This game is unreal 🍿"]:good?LIVE_UP:LIVE_DN)} ${b.length<80?`(${b})`:""}`.trim(),t:`${periodName(g.half)} ${mmss(g.clock)}`})}
  if(g.half===2&&!W.htPost){W.htPost=1;const a=T(g.away),h=T(g.home);W.lv.unshift({h:"@CBBonCourtside",n:"Courtside Central",v:true,txt:`Halftime: ${h.abbr} ${g.score[g.home]}, ${a.abbr} ${g.score[g.away]}. ${Math.abs(g.score[g.home]-g.score[g.away])<=4?"Anybody's game.":"Big second half coming."}`,t:"HALF"})}
  if(g.over&&!W.lvDone){W.lvDone=1;const best=W.lv.slice(0,2);best.reverse().forEach(x=>post({h:x.h,n:x.n,v:x.v,txt:x.txt,tag:"Live",likes:clout(1)}))}
  W.lv.length=Math.min(W.lv.length,6);
}
function liveFeedHTML(W){if(!W.lv||!W.lv.length)return "";return `<div class="panel livefeed" data-c="blue"><h3>Courtside live <span class="livedot" aria-hidden="true"></span></h3>${W.lv.map(x=>`<div class="lvp"><span class="sub">${esc(x.t)}</span> <b>${esc(x.n||x.h)}</b> ${esc(x.txt)}</div>`).join("")}</div>`}

// ===== Feed rendering =====
const CFILT=[["all","For you"],["team","Your team"],["rivals","Rivals"],["media","Media"],["viral","Viral"],["recruit","Recruiting"],["polls","Polls"]];
function postMatch(p,f){
  const me=T(S.user),tg=p.tag||"",h=p.h||"";
  if(f==="all")return true;if(f==="team")return p.mine||h.includes(me.abbr)||(p.txt||"").includes(me.name);
  if(f==="rivals")return /Rival|Feud|Rivalry/.test(tg)||(S.rc&&S.rc.ids||[]).some(id=>h.includes(T(id).abbr));
  if(f==="media")return p.v&&!p.mine&&!/^@Coach/.test(h);if(f==="viral")return !!p.viral;if(f==="recruit")return /Recruit|Portal|Walk-on/.test(tg);if(f==="polls")return !!p.poll;return true;
}
function ensureIds(){S.fid=S.fid||0;for(const p of S.feed||[])if(p.id==null)p.id=++S.fid}
function cardHTML(c){return `<div class="bscard"><div><i style="background:${c.ac}"></i><b>${esc(c.a)}</b><span>${c.as}</span></div><div><i style="background:${c.hc}"></i><b>${esc(c.h)}</b><span>${c.hs}</span></div><em>FINAL${c.ot?` · ${c.ot>1?c.ot:""}OT`:""}</em>${c.top?`<small>${esc(c.top)}</small>`:""}${c.otop?`<small>${esc(c.otop)}</small>`:""}</div>`}
function pollHTML(p){const P=p.poll,done=P.mine!=null||P.final!=null;
  return `<div class="poll">${P.opts.map((o,i)=>done?`<div class="popt ${P.final===i?"win":""} ${P.mine===i?"mine":""}"><i style="width:${Math.round(o.v)}%"></i><span>${esc(o.t)}${P.final===i?" ✓":""}</span><b>${Math.round(o.v)}%</b></div>`:`<button class="popt btn-opt" data-act="fVote" data-id="${p.id}" data-o="${i}">${esc(o.t)}</button>`).join("")}<span class="sub">${fmtK(P.votes)} votes${P.final!=null?" · Final":P.mine!=null?" · You voted":""}</span></div>`}
function postHTML(p,full){
  const av=p.mine?`<div class="pav coachav">${coachSVG((S.coach&&S.coach.look)||"zip",T(S.user),34)}</div>`:`<div class="pav" aria-hidden="true">${esc((p.n||p.h).replace("@","").slice(0,1).toUpperCase())}</div>`;
  const rep=(p.rep||[]).slice(0,full?6:2);
  return `<div class="post ${p.viral?"viral":""} ${p.mine?"mine":""}">${av}<div style="min-width:0"><div class="ph"><b>${esc(p.n||p.h.slice(1))}</b>${p.v?'<span class="pver" title="Verified">✔</span>':""}<span class="sub">${esc(p.h)}</span>${p.tag?`<span class="tag">${esc(p.tag)}</span>`:""}</div>
    <p>${esc(p.txt)}</p>${p.card?cardHTML(p.card):""}${p.poll?pollHTML(p):""}
    <div class="pf"><button class="pact ${p.liked?"on":""}" data-act="fLike" data-id="${p.id}" aria-pressed="${!!p.liked}">♥ ${fmtK(p.likes)}</button><button class="pact ${p.rted?"on":""}" data-act="fRt" data-id="${p.id}" aria-pressed="${!!p.rted}">🔁 ${fmtK(p.rt)}</button>${!p.mine&&!isMP()?`<button class="pact" data-act="fReply" data-id="${p.id}">💬 ${fmtK((p.rep||[]).length*(p.viral?1300:p.mine?40:7)+Math.round(p.likes/90))}</button>`:`<span>💬 ${fmtK((p.rep||[]).length*(p.viral?1300:40)+Math.round(p.likes/90))}</span>`}</div>
    ${S.replyTo===p.id?`<div class="qrep">${Object.entries(QREP).map(([k,x])=>`<button class="cpk" data-act="fSend" data-id="${p.id}" data-k="${k}"><span>${x.i}</span>${esc(x.n)}</button>`).join("")}</div>`:""}
    ${rep.length?`<div class="preps">${rep.map(r=>`<div class="prep ${r.mine?"mine":""}"><b>${esc(r.n||r.h.slice(1))}</b>${r.v?'<span class="pver" title="Verified">✔</span>':""}<span class="sub">${esc(r.h)}</span><p>${esc(r.txt)}</p></div>`).join("")}</div>`:""}</div></div>`;
}
function feedHTML(n,list){ensureIds();const F=(list||S.feed||[]).slice(0,n);if(!F.length)return '<p class="muted">Nothing here yet. Play a game.</p>';return `<div class="feed">${F.map(p=>postHTML(p,n>5)).join("")}</div>`}
function trending(){
  const F=(S.feed||[]).slice(0,50),cnt={},me=T(S.user);
  const bump=(k,w)=>{cnt[k]=(cnt[k]||0)+w};
  for(const p of F){const t=p.tag||"";if(/Court storm/.test(t))bump("#CourtStorm",6);if(/Viral/.test(t))bump(`#Coach${(S.coach.name||me.abbr).replace(/\W/g,"")}`,5);if(t==="Upset")bump("#BracketBusted",3);if(/Rival|Feud/.test(t))bump("#CoachBeef",3);if(t==="Rivalry")bump(`#${me.abbr}Rivalry`,4);if(/Recruit|Portal/.test(t))bump("#SigningSzn",2);if(t==="Brawl")bump("#BenchesClear",5);if(t==="Press")bump("#PresserMoments",2);
    for(const tm of S.teams)if((p.txt||"").includes(tm.name)&&tm.pres>=3)bump(`#${tm.name.replace(/\W/g,"")}`,1)}
  bump(`#${me.abbr}Nation`,3);return Object.entries(cnt).sort((a,b)=>b[1]-a[1]).slice(0,6).map(([k,v])=>[k,Math.round(v*(140+Math.random()*90))]);
}
function profileHTML(){
  if(isMP())return "";const P=prof(),me=T(S.user),L=sentLbl(P.sent),D=DEMEANOR[S.coach.dem];
  return `<div class="panel cprof" style="--c1:${me.c1}"><div class="cpban"></div><div class="cprow">${coachSVG((S.coach&&S.coach.look)||"zip",me,64)}<div style="min-width:0"><b class="cpname">Coach ${esc(S.coach.name||me.abbr)} <span class="pver">✔</span></b>
    <span class="sub">@Coach${esc((S.coach.name||me.abbr).replace(/\W/g,""))} · Head coach, ${esc(me.name)}${D?` · ${D.i} ${esc(D.n)}`:""}</span>
    <div class="cpstats"><span><b>${fmtK(P.followers)}</b> followers</span><span><b>${P.following}</b> following</span><span><b>${P.posts}</b> posts</span></div></div></div>
    <div class="sentm"><span>Fan approval</span><div class="sbar"><i style="width:${P.sent}%"></i></div><b class="${L[2]}">${L[1]} · ${Math.round(P.sent)}%</b></div>
    ${folBoost()>.004?`<p class="sub">Your following is big enough to help on the recruiting trail.</p>`:""}</div>`;
}
function tabFeed(){
  ensureIds();const f=S.cfilt||"all",list=(S.feed||[]).filter(p=>postMatch(p,f));S.feedSeen=S.fid||0;const tr=trending();
  return `${profileHTML()}${composerHTML()}<div class="cswrap"><div class="panel" data-c="blue"><div class="row" style="justify-content:space-between"><h3>Courtside</h3><span class="sub">${list.length} posts</span></div>
    <div class="cfilt">${CFILT.map(([k,l])=>`<button class="uchip ${f===k?"on":""}" data-act="cFilt" data-k="${k}" aria-pressed="${f===k}">${esc(l)}</button>`).join("")}</div>${feedHTML(40,list)}</div>
    <aside class="panel trendp" data-c="amber"><h3>Trending</h3><ol class="trend">${tr.map(([k,v])=>`<li><b>${esc(k)}</b><span class="sub">${fmtK(v)} posts</span></li>`).join("")}</ol></aside></div>`;
}
const feedCard=()=>(S.feed||[]).length?`<div class="panel" data-c="blue"><div class="row" style="justify-content:space-between"><h3>Courtside</h3><button class="small-btn" data-act="tab" data-t="feed">See all</button></div>${feedHTML(3)}</div>`:"";
const feedUnread=()=>{if(!S||!S.feed)return 0;ensureIds();return S.feed.filter(p=>p.id>(S.feedSeen||0)&&!p.mine).length};

// ===== Likes, reposts, quick replies =====
const QREP={clap:{n:"Clap back",i:"🔥"},laugh:{n:"Laugh it off",i:"😂"},thanks:{n:"Show love",i:"🙏"}};
function fLike(id){const p=(S.feed||[]).find(x=>x.id===id);if(!p)return;p.liked=!p.liked;p.likes+=p.liked?1:-1}
function fRt(id){const p=(S.feed||[]).find(x=>x.id===id);if(!p||p.rted)return;p.rted=true;p.rt++;if(!p.mine){const P=prof();P.followers+=Math.round(p.likes*.004)}}
function fSend(id,k){
  const p=(S.feed||[]).find(x=>x.id===id);if(!p||isMP())return;S.replyTo=null;const me=T(S.user),name=p.n||p.h,rival=/^@Coach/.test(p.h)&&!p.mine?S.teams.find(t=>coachHandle(t)===p.h):null;
  const txt=k==="clap"?pick([`Respectfully, ${name}, see you on the court.`,`Save this tweet. You'll want it later.`,`Funny. Scoreboard says otherwise.`,`Keep that same energy when we play.`,`Noted. 📝`])
    :k==="laugh"?pick(["😂😂😂","This is my favorite post today","LOL. Okay.","Lmao I needed that","Somebody frame this 😂"])
    :pick([`Appreciate you, ${name}! 🙏`,`This is why we do it. Thank you!`,`Love our fans. ❤️`,`Means a lot. Let's keep it rolling.`,`🙏🏀`]);
  (p.rep=p.rep||[]).unshift({h:`@Coach${(S.coach.name||me.abbr).replace(/\W/g,"")}`,n:`Coach ${S.coach.name||me.abbr}`,v:true,mine:true,txt});
  const P=prof();P.posts++;p.likes+=Math.round(clout(k==="clap"?.6:.25));
  if(k==="clap"){if(rival){addBeef(rival,6);p.rep.splice(1,0,{h:coachHandle(rival),n:`Coach ${coachOf(rival).n}`,v:true,txt:coachSays(rival,"reply",1)})}P.sent=clamp(P.sent+(Math.random()<.5?2:-1),5,98);if(Math.random()<.18+(isDem("kiff")?.25:0)){p.viral=true;p.likes+=clout(15);wire("Viral",`Coach ${S.coach.name||me.abbr}'s reply to ${name} is going viral.`)}}
  if(k==="thanks")P.sent=clamp(P.sent+1.5,5,98);
}

// ===================== SPORTS ACCOUNTS =====================
// Ten big accounts, each with its own style. After every game the most relevant ones chime in.
const SPORTS={
  alert:["@HoopsCenterHQ","Hoops Center"],bucket:["@BucketReport","Bucket Report"],meme:["@HardwoodMemes","Hardwood Memes"],nerd:["@BoxScoreNerd","Box Score Nerd"],
  bracket:["@BracketBotCBB","Bracket Bot"],radar:["@RecruitRadar","Recruit Radar"],odds:["@LineMoversCBB","Line Movers"],poll:["@PollWatchCBB","Poll Watch"],
  oldhead:["@OldHeadHoops","Old Head Hoops"],hype:["@CBBHypeHouse","CBB Hype House"]};
function sportsLines(c){
  const me=c.me,op=c.op,W=c.won?me:op,L=c.won?op:me,ws=Math.max(c.ms,c.os),ls=Math.min(c.ms,c.os),key=c.won?c.top:c.otop,gm=c.gm,u=c.u;
  const exp=gm.h===u?expMargin(gm.h,gm.a,gm.neutral):-expMargin(gm.h,gm.a,gm.neutral),act=c.ms-c.os,fav=exp>=0,spread=Math.abs(Math.round(exp*2)/2);
  return [
  ["alert",c.ro<=10||c.ru<=10||c.bz||c.ot>=2,9,`🚨 FINAL${c.ot?` (${c.ot>1?c.ot:""}OT)`:""}: ${c.ro<=25&&!c.won?`No. ${c.ro} `:c.ru<=25&&c.won?`No. ${c.ru} `:""}${W.name} ${ws}, ${L.name} ${ls}${c.bz?" ON A BUZZER-BEATER":""}.`],
  ["alert",true,3,`FINAL: ${W.name} ${ws}, ${L.name} ${ls}.`],
  ["bucket",key&&key.b.pts>=25,8,()=>`${nm(key)} went OFF for ${key.b.pts} 😤🔥 ${ln(key)}`],["bucket",c.hot||c.ohot,7,()=>{const h=c.hot||c.ohot;return `${nm(h)} from DEEP. ${h.b.tpm} threes 🎯🎯🎯`}],
  ["bucket",c.bz,10,()=>`${c.bz.n}... AT THE BUZZER 😱😱😱 ${me.name} WIN IT`],
  ["meme",c.mg>=22,8,`${L.abbr} defense tonight: 🧍🧍🧍🧍🧍`],["meme",c.tov>=17||c.otov>=17,7,`${c.tov>=17?me.abbr:op.abbr} ball security: 🧈🙌`],["meme",c.blown>=12,8,`${me.abbr} with a ${c.blown}-point lead: 😎\n${me.abbr} 20 minutes later: 💀`],
  ["meme",c.cb>=12,8,`${op.abbr} fans at halftime: 🥳\n${op.abbr} fans now: 🧎‍♂️`],["meme",c.ot>=2,6,`Nobody:\n${me.abbr}-${op.abbr}: let's play another overtime`],
  ["meme",c.cold,5,()=>`${nm(c.cold)} tonight (${sl(c.cold)}): "I'm open!" Everyone: 😐`],
  ["nerd",key&&key.b.pts>=30,7,()=>`${nm(key)}: ${key.b.pts} pts on ${sl(key)} shooting. Only a handful of games like that in college hoops this season.`],
  ["nerd",c.reb-c.oreb>=12||c.oreb-c.reb>=12,5,`Rebounding margin of ${Math.abs(c.reb-c.oreb)} in ${me.abbr}-${op.abbr}. That's not a typo.`],
  ["nerd",c.lc>=12,5,`${c.lc} lead changes in ${me.abbr}-${op.abbr}. Absolute coin flip of a game.`],["nerd",c.tpa>=28,4,`${me.abbr} hoisted ${c.tpa} threes tonight and made ${c.tpm} (${Math.round(c.tpm/c.tpa*100)}%).`],
  ["bracket",S.phase==="regular"&&S.day>=10,6,`Updated projection: ${me.name} ${c.won?"↑":"↓"} ${c.netU<=8?"No. 1-2 seed line":c.netU<=24?"protected seed territory":c.netU<=45?"comfortably in":c.netU<=60?"on the bubble":"outside the field"} (NET ${c.netU}).`],
  ["radar",c.home&&c.won&&(c.ro<=25||c.riv),6,`Three top-50 recruits were in ${me.arena} tonight. That atmosphere sells itself.`],["radar",c.fresh,5,()=>`Freshman ${nm(c.fresh)} looks like the steal of his recruiting class.`],
  ["odds",true,4,fav?(act>exp?`${me.abbr} (-${spread}) covered with room to spare.`:act>0?`${me.abbr} won but didn't cover -${spread}. Bettors are fuming.`:`${me.abbr} were ${spread}-point favorites and LOST. Brutal.`):(act>0?`${me.abbr} (+${spread}) won outright as underdogs. 💰`:act>-spread?`${me.abbr} covered +${spread} in the loss.`:`${me.abbr} (+${spread}) didn't cover.`)],
  ["poll",c.won&&c.ro<=15,7,`Expect ${me.name} to make a big jump in Monday's poll after beating No. ${c.ro}.`],["poll",!c.won&&c.ru<=15&&c.netO>60,7,`No. ${c.ru} ${me.name} lost to an unranked ${op.name}. They're sliding Monday.`],
  ["oldhead",c.mg>=20||c.tpa>=30,4,c.tpa>=30?`${c.tpa} threes?? In my day we passed the ball and got a layup.`:`A ${c.mg}-point game. Back in '89 we'd have called that a scrimmage.`],
  ["oldhead",c.reb-c.oreb>=10,4,`Somebody on ${me.abbr} learned to box out. Beautiful. Brings a tear to my eye.`],
  ["hype",c.riv,8,()=>`${c.riv.toUpperCase()} DELIVERED 🔥 ${W.abbr} take it ${ws}-${ls}`],["hype",c.home&&c.won&&S.ss&&S.ss.team===u&&S.ss.energy>=75,6,`${S.ss?S.ss.name:"The students"} were UNREAL tonight. Best atmosphere in the country? 🔊`],
  ["hype",c.streak>=5,6,c.won?`${me.name} have won ${c.streak} in a row. Who's stopping them?? 👀`:`${me.name} have lost ${c.streak} straight. Rock bottom or nah?`]];
}
function sportsAccounts(gm){
  const c=GCTX;if(!c||isMP())return;const L=sportsLines(c).filter(x=>x[1]).map(x=>({k:x[0],w:x[2]*(.6+Math.random()*.8),t:x[3]})).sort((a,b)=>b.w-a.w);
  const seen=new Set(),out=[];for(const x of L){if(seen.has(x.k))continue;seen.add(x.k);out.push(x);if(out.length>=(c.ro<=10||c.riv||c.bz?5:3))break}
  for(const x of out.reverse()){const [h,n]=SPORTS[x.k],txt=typeof x.t==="function"?x.t():x.t;post({h,n,v:true,txt,tag:x.k==="meme"?"Meme":x.k==="odds"?"Odds":x.k==="bracket"?"Bracketology":x.k==="alert"?"Final":"",likes:clout(x.k==="meme"?3:x.k==="alert"?2.5:1.2),rep:fanReplies(c,x.k,3+Math.floor(Math.random()*3)),viral:x.k==="meme"&&Math.random()<.2})}
}

// ===================== FAN PERSONAS =====================
// Each fan has a type, so replies sound like real people: the superfan, the doomer, the stats guy, the bandwagoner...
const PERSONA={
  superfan:{w:(c)=>c.won?5:1,lines:c=>c.won?["I'd die for this team. I mean it.","BEST TEAM IN AMERICA AND IT'S NOT CLOSE",`${c.top?nm(c.top):"Our guy"} for president`,"I'm getting this score tattooed","Booking the Final Four hotel right now"]:["Still my team. Always.","We'll bounce back. Believe!!","One loss. Relax everybody."]},
  doomer:{w:(c)=>c.won?1.5:5,lines:c=>c.won?["We'll lose by 20 next week, watch","Enjoy it. It won't last.","Won, but that defense worries me"]:["Season's over. Wake me up next year.","Fire everyone. Start over.","I've seen this movie before. It ends badly.",`${c.tov} turnovers. I'm done.`]},
  stats:{w:()=>3,lines:c=>[`${c.me.abbr} shot ${c.fg}% vs ${c.op.abbr}'s ${c.ofg}%. That's the whole story.`,`Turnovers: ${c.me.abbr} ${c.tov}, ${c.op.abbr} ${c.otov}.`,`Rebounds ${c.reb}-${c.oreb}. ${c.reb>=c.oreb?"Won the glass.":"Lost the glass."}`,`${c.tpm}-${c.tpa} from three for ${c.me.abbr}.`]},
  bandwagon:{w:(c)=>c.won&&c.ru<=25?4:1,lines:c=>["Been a fan since day one (last Tuesday)","Wait, we're good now?? Where do I buy a jersey","New fan here. Is it always this fun?"]},
  alum:{w:()=>2,lines:c=>[`Class of '98 and I've never been prouder`,`Watching from the office. Pretending to work. GO ${c.me.abbr.toUpperCase()}`,"My kids are going to this school whether they like it or not"]},
  troll:{w:(c)=>c.won?3:4,lines:c=>c.won?["Lucky","Refs","Wait till March 🥱","Who did you beat? Nobody","Overrated and everybody knows it"]:[`${c.me.abbr} is a fraud. Told y'all.`,"LMAOOOO","Not even close 😂","Pack it up"]},
  student:{w:(c)=>c.home?4:1,lines:c=>[`I lost my voice. Worth it 🗣️`,`${S.ss&&S.ss.team===c.u?S.ss.name:"The student section"} was SHAKING tonight`,"I have an 8am and I don't care","We camped out for this and it was worth it"]},
  ref:{w:(c)=>c.fta-c.ofta>=6||c.ofta-c.fta>=6?4:.6,lines:c=>[`Free throws ${c.fta}-${c.ofta}. Explain that.`,"The refs need to be investigated 🦓","Whistle was one-sided all night"]},
  mom:{w:()=>.8,lines:c=>[`So proud of all you boys! ${c.top?nm(c.top):""} you were wonderful 💕`,"Everyone please be nice in the comments 😊","Great game! Don't forget to eat your vegetables!"]}};
const PNAMES={superfan:["@BleedTeamColors","@DieHardDanny","@SuperFanSue"],doomer:["@AlwaysDoomed","@SadFanSteve","@ItsOverJoe"],stats:["@TempoFreeTom","@KenPomKid","@EffMarginEd"],bandwagon:["@NewFanNate","@HopOnHolly"],
  alum:["@ClassOf98Carl","@AlumniAnna"],troll:["@RatioKing","@HaterHank","@CopeLord"],student:["@SeniorSectionSam","@FrontRowFreddie","@LoudLizzie"],ref:["@RefWatchRick","@WhistleWatcher"],mom:["@HoopMom4Life","@ProudMamaBear"]};
function fanReplies(c,kind,n){
  const out=[],used=new Set(),W=Object.entries(PERSONA).map(([k,p])=>[k,p.w(c)]);
  for(let i=0;i<n*3&&out.length<n;i++){let r=Math.random()*W.reduce((a,b)=>a+b[1],0),k=W[0][0];for(const [kk,w] of W){r-=w;if(r<=0){k=kk;break}}
    const t=pick(PERSONA[k].lines(c));if(!t||used.has(t)||used.has(k))continue;used.add(t);used.add(k);out.push({h:pick(PNAMES[k]),n:"",txt:t.trim()})}
  return out;
}
// Replies on non-user headline posts (upsets, buzzer-beaters, court storms around the country).
function wireReplies(tag){
  const L={Upset:["BRACKET IMPLICATIONS 👀","This sport is beautiful","Ranked teams are scared now","I picked this. Nobody believed me."],"Buzzer-beater":["I JUMPED OFF MY COUCH","No way. NO WAY.","Shot of the year?","Run it back 10 times"],
    "Court storm":["Rush the court!!!","Somebody's going to lose a shoe","Best tradition in sports","Fine them, they don't care 😂"],Brawl:["Not the benches clearing 😭","Suspensions incoming","This rivalry is TOXIC and I love it"]}[tag];
  if(!L)return undefined;const used=new Set();return [...Array(3)].map(()=>{let t=pick(L);for(let i=0;i<4&&used.has(t);i++)t=pick(L);used.add(t);return {h:pick(RFAN),n:"",txt:t}});
}

// ===================== STUDENT SECTIONS, TURNED UP =====================
const SF_NICK=["Body Paint","Megaphone","Bucket Hat","Cardboard Cutout","Shirtless","Tuba","Foam Finger","Wig"];
function superfan(){const X=ss();if(!X.sf){X.sf={n:pick(FIRST),nick:pick(SF_NICK),followers:Math.round(800+Math.random()*2000),famous:false}}return X.sf}
const sfHandle=sf=>`@${sf.nick.replace(/\W/g,"")}${sf.n}`;
const sfName=sf=>`${sf.nick} ${sf.n}`;
function superfanAfter(gm){
  if(isMP()||S.phase==="h2h")return;const u=S.user;if(gm.h!==u||gm.neutral)return;const c=GCTX,sf=superfan(),X=ss();if(!c)return;
  if(c.won&&Math.random()<.6){const txt=pick([`I painted my whole body ${pick(["blue","red","gold","team colors"])} and we WON. Coincidence? No. 🎨`,`They put me on the jumbotron 3 times tonight. I'm a celebrity now 📺`,`${c.top?nm(c.top):"Our star"} pointed at me after a three. I'll never wash this hand.`,`Lost my voice in the first half. Kept screaming anyway. ${c.ms}-${c.os}! 🗣️`,`Security asked me to sit down. I said no. We won. 😤`]);
    const viral=Math.random()<.15+(c.ro<=15?.2:0);sf.followers=Math.round(sf.followers*(viral?1.8:1.06));if(viral&&!sf.famous){sf.famous=true;news(`Your student section's ${sfName(sf)} went viral. He's officially a campus celebrity.`)}
    post({h:sfHandle(sf),n:sfName(sf),txt,tag:"Students",viral,likes:clout(viral?18:1.5),rep:fanReplies(c,"student",3)})}
  else if(!c.won&&Math.random()<.35)post({h:sfHandle(sf),n:sfName(sf),txt:pick(["Rough one. I'll be back Saturday. Louder. 😤","Still the best fans in America. Heads up, team.","I cried in the parking lot. Back next game."]),tag:"Students",likes:clout(.8)});
  ssAchCheck(gm);
}
// Live: a decibel meter, card stunts at tip-off and a halftime half-court shot.
function noiseBar(W){
  const g=W.g;if(S.phase==="h2h"||W.kind!=="user"||g.home!==S.user||g.neutral||!S.ss||S.ss.team!==S.user||g.over)return "";const X=S.ss,m=(g.mom||0),lead=g.score[g.home]-g.score[g.away];
  W.spike=Math.max(0,(W.spike||0)*.9);const db=Math.round(clamp(84+X.energy*.2+Math.max(0,m)*8+(lead>=10?3:0)+(lead<0&&g.half>=2&&g.clock<300?3:0)+W.spike*.8,80,122));W.db=Math.max(W.db||0,db);
  return `<div class="noise"><span>🔊 ${esc(X.name)}</span><div class="nbar"><i style="width:${clamp((db-80)/44*100,0,100)}%"></i></div><b class="num">${db} dB</b>${db>=115?'<span class="tag bad">DEAFENING</span>':""}</div>`;
}
const STUNTS=["{A} 🏀","BEAT {O}","{SS}","WE ARE {A}","OUR HOUSE","{A} 🔥 {A} 🔥","GO {A} GO"];
function studentLive(W,bf){
  const g=W.g;if(S.phase==="h2h"||W.kind!=="user"||g.home!==S.user||g.neutral||!S.ss||S.ss.team!==S.user)return;const X=S.ss,u=S.user;
  if(!W.stunt){W.stunt=1;const gm={h:g.home,a:g.away,neutral:false,type:g.type,label:g.label};if(hypeOf(gm)>=55){const t=pick(STUNTS).replace(/\{A\}/g,T(u).abbr).replace(/\{O\}/g,T(g.away).abbr.toUpperCase()).replace(/\{SS\}/g,X.name.replace(/^The /,"").toUpperCase());
    W.banner=`${X.name} unveils a card stunt: "${t}" 🎴`;W.spike=10;(W.lv=W.lv||[]).unshift({h:`@${T(u).abbr}Students`,n:X.name,txt:`CARD STUNT: "${t}" 🎴 The whole section is in on it.`,t:"Tip-off"})}}
  if(g.score[u]-bf.u>=3)W.spike=Math.min(14,(W.spike||0)+6);
  if(g.half===2&&!W.hcs){W.hcs=1;if(Math.random()<.3){const sf=superfan(),made=Math.random()<.22,nm2=made?sfName(sf):`a ${pick(["sophomore","junior","freshman"])} in the student section`;
    W.lv=W.lv||[];W.lv.unshift({h:"@CBBonCourtside",n:"Courtside Central",v:true,txt:made?`🚨 ${nm2} JUST HIT THE HALF-COURT SHOT FOR FREE TUITION!!! The building EXPLODED.`:`Halftime half-court shot from ${nm2}... off the back iron. So close.`,t:"HALF"});
    if(made){W.banner=`🎓 ${nm2} drains the half-court shot for FREE TUITION!`;W.spike=14;W.hcsMade=nm2}}}
  if(g.over&&!W.dbSaved){W.dbSaved=1;X.maxDb=Math.max(X.maxDb||0,W.db||0)}
  if(g.over&&W.hcsMade&&!W.hcsPosted){W.hcsPosted=1;post({h:"@CBBonCourtside",n:"Courtside Central",v:true,txt:`${W.hcsMade} hit a half-court shot at halftime of ${T(g.away).abbr}-${T(u).abbr} for free tuition. Best moment of the night. 🎓`,tag:"🔥 Viral",viral:true,likes:clout(25),rep:[{h:"@StudentDebtSucks",n:"",txt:"I've never been happier for a stranger"},{h:pick(RFAN),n:"",txt:"GIVE THAT KID A SCHOLARSHIP (oh wait)"},{h:pick(RFAN),n:"",txt:"Best thing that happened in college hoops today"}]})}
}
// National student section rankings.
function ssRankings(){
  const u=S.user;const L=S.teams.map(t=>{let v;if(t.id===u&&S.ss&&S.ss.team===u)v=S.ss.energy*.75+crowdOf(t)*1.6+(S.storms||0)*2+S.ss.trad.length*2;else{const r=mulberry32(t.id*131+S.season*7);v=crowdOf(t)*3.4+t.pres*5+r()*20+(t.pres>=4?10:0)}return {id:t.id,v}}).sort((a,b)=>b.v-a.v);
  return L;
}
function ssRankPost(){
  if(!S||S.phase!=="regular"||isMP()||!S.ss||S.ss.team!==S.user||S.day%7!==6)return;const L=ssRankings(),r=L.findIndex(x=>x.id===S.user)+1;const X=S.ss,prev=X.rank;X.rank=r;
  if(r<=10)post({h:"@CBBHypeHouse",n:"CBB Hype House",v:true,txt:`🔊 Student section power rankings: ${L.slice(0,5).map((x,i)=>`${i+1}. ${T(x.id).abbr}`).join(" · ")}${r>5?` ... ${r}. ${T(S.user).abbr}`:""}`,tag:"Students",likes:clout(2),rep:[{h:`@${T(S.user).abbr}Students`,n:X.name,txt:r===1?"NUMBER ONE. NOBODY LOUDER. 🗣️":prev&&r<prev?`Up to No. ${r}. Coming for No. 1 😤`:`No. ${r}?? Disrespect. Watch Saturday.`}]});
}
const SS_ACH=[["storm","Storm the court","Storm the court after a big home win"],["max","Max volume","Hit 100 student energy"],["dB","Ear-splitting","Reach 118 dB in a live home game"],["top5","Elite section","Rank top 5 nationally"],["streak","Fortress","Win 8 straight home games"],["famous","Campus celebrity","Your superfan goes viral"]];
function ssAchCheck(gm){
  const X=ss();X.ach=X.ach||{};const got=k=>{if(X.ach[k])return;X.ach[k]=S.season;const a=SS_ACH.find(x=>x[0]===k);news(`🏅 Student section milestone: ${a[1]}!`);X.energy=Math.min(100,X.energy+2)};
  if((S.storms||0)>0)got("storm");if(X.energy>=100)got("max");const rk=ssRankings().findIndex(x=>x.id===S.user)+1;if(rk&&rk<=5)got("top5");if(superfan().famous)got("famous");if((X.maxDb||0)>=118)got("dB");
  const hs=[...S.results].reverse().filter(r=>r.h===S.user&&!r.neutral);let st=0;for(const r of hs){if(r.hs>r.as)st++;else break}if(st>=8)got("streak");
}
function rivalCountdown(){
  if(!S||S.phase!=="regular"||isMP()||!S.ss||S.ss.team!==S.user)return;const u=S.user;for(let d=S.day+1;d<=S.day+3&&d<S.schedule.length;d++){const g=S.schedule[d].find(p=>p[0]===u||p[1]===u);if(!g)continue;const o=g[0]===u?g[1]:g[0];
    if(!rivalryOf(u,o))continue;S.cdown=S.cdown||{};const k=`${S.season}-${d}`;if(S.cdown[k])return;S.cdown[k]=1;const n=d-S.day;
    post({h:`@${T(u).abbr}Students`,n:S.ss.name,txt:`${n} DAY${n>1?"S":""} UNTIL ${T(o).name.toUpperCase()}. ${pick(["Clear your schedules.","Start practicing the chants.","Paint is on sale. Buy it all.","We're camping out. Bring blankets."])} 😤`,tag:"Students",likes:clout(2),rep:fanReplies({won:true,home:true,u,me:T(u),op:T(o),top:null,tov:0,otov:0,fg:0,ofg:0,reb:0,oreb:0,tpm:0,tpa:0,fta:0,ofta:0,ru:rankOf(u)},"student",2)});return}
}
function studentExtras(){
  if(isMP()||!S.ss||S.ss.team!==S.user)return "";const X=ss(),sf=superfan(),L=ssRankings(),r=L.findIndex(x=>x.id===S.user)+1;X.ach=X.ach||{};
  return `<div class="grid2"><div class="panel" data-c="amber"><h3>Student section rankings</h3><ol class="ssrank">${L.slice(0,10).map((x,i)=>`<li class="${x.id===S.user?"me":""}">${badge(T(x.id))} ${esc(T(x.id).name)}</li>`).join("")}</ol>${r>10?`<p class="sub">You: No. ${r}</p>`:""}</div>
    <div class="panel" data-c="blue"><h3>Superfan</h3><p class="sfname">${esc(sfName(sf))}${sf.famous?' <span class="tag amber">Campus celebrity</span>':""}</p><p class="sub">${esc(sfHandle(sf))} · ${fmtK(sf.followers)} followers</p>
      <p class="muted" style="font-size:13px">The face of ${esc(X.name)}. Front row, every game, posts after every home win.</p>
      <h3>Milestones</h3><div class="ssach">${SS_ACH.map(([k,n,d])=>`<div class="${X.ach[k]?"on":""}" title="${esc(d)}"><b>${X.ach[k]?"🏅":"🔒"} ${esc(n)}</b><span class="sub">${esc(d)}</span></div>`).join("")}</div></div></div>`;
}

// ===================== NIL MARKETPLACE =====================
const BRANDS=["Mario's Pizza","Big Al's Ford","Bolt Energy","Courtside Kicks","Campus Car Wash","Hydro Sports Drink","DreamRest Mattress","Golden Wings","Bright Smile Dental","Lucky Lane Bowling","FitFuel Protein","Main St. Barbershop","Thunder Gaming Chairs","Hometown Credit Union","Glide Headphones","Big Bear BBQ","Rally Gear Apparel","Crown Jewelers"];
function nil(){if(!S.nil||S.nil.team!==S.user)S.nil={team:S.user,fund:Math.round(80000+T(S.user).pres*60000),offers:[],deals:{},spent:{}};return S.nil}
const money=n=>n>=1e6?`$${(n/1e6).toFixed(2).replace(/\.?0+$/,"")}M`:`$${Math.round(n/1000)}K`;
function nilVal(p){const g=Math.max(1,p.s.g),ppg=p.s.pts/g;return Math.max(5000,Math.round(((p.ovr-60)*7000+ppg*5000+(p.st>=5?40000:0))/1000)*1000)}
const nilTotal=p=>{const N=S.nil;if(!N||N.team!==S.user)return 0;return (N.deals[p.id]||[]).reduce((a,d)=>a+d.amt,0)+(N.spent[p.id]||0)};
const nilBoost=()=>{const N=S.nil;if(!N||N.team!==S.user||isMP())return 0;const tot=N.fund+Object.values(N.deals).flat().reduce((a,d)=>a+d.amt,0);return clamp(tot/4e6*.03,0,.03)};
function nilAfter(gm){
  if(isMP()||S.phase==="h2h")return;const u=S.user;if(gm.h!==u&&gm.a!==u)return;const N=nil(),c=GCTX,won=gm.winner===u,t=T(u);
  N.fund+=Math.round((won?(c&&c.ro<=25?60000:25000):8000)*(.6+t.pres*.15));
  N.offers=N.offers.filter(o=>o.until>S.day||S.phase!=="regular");
  if(N.offers.length<4&&Math.random()<.45){const star=c&&c.top&&gameScore(c.top.b)>=14?c.top.p:pick(starters(t));if(star&&!N.offers.some(o=>o.pid===star.id)){
    const amt=Math.round(nilVal(star)*(.25+Math.random()*.5)/1000)*1000,o={id:(N.oid=(N.oid||0)+1),pid:star.id,brand:pick(BRANDS),amt,until:(S.day||0)+4};N.offers.push(o);
    news(`💰 NIL offer: ${o.brand} wants ${star.n} (${money(amt)}). Check the NIL tab.`)}}
}
function nilAccept(id){
  const N=nil(),o=N.offers.find(x=>x.id===id);if(!o)return;const p=PL[o.pid];N.offers=N.offers.filter(x=>x!==o);if(!p)return;
  (N.deals[p.id]=N.deals[p.id]||[]).push({brand:o.brand,amt:o.amt,season:S.season});if(p.rel!=null)p.rel=Math.min(100,p.rel+8);
  post({h:`@${p.n.split(" ")[0]}${p.no}`,n:p.n,txt:`Proud to partner with ${o.brand}! 🤝 ${pick(["Go get some wings, y'all.","Link in bio.","Dreams come true.","Hometown love."])}`,tag:"NIL",likes:clout(1.5),rep:[{h:"@"+o.brand.replace(/\W/g,""),n:o.brand,v:true,txt:`Welcome to the team, ${p.n.split(" ")[0]}! 🔥`},{h:pick(RFAN),n:"",txt:pick(["Bag secured 💰","Get that money king","Must be nice 😂"])}]});
  // Jealousy: better or equal teammates without a deal notice.
  const me=T(S.user),j=me.roster.filter(q=>q!==p&&q.ovr>=p.ovr&&nilTotal(q)<nilTotal(p));for(const q of j)if(q.rel!=null)q.rel=Math.max(0,q.rel-4);
  if(j.length)news(`${j[0].n} noticed ${p.n}'s new NIL deal. He's wondering where his is.`);
}
function nilDecline(id){const N=nil();N.offers=N.offers.filter(x=>x.id!==id)}
function nilPay(pid){const N=nil(),p=PL[pid];if(!p)return;const amt=Math.round(nilVal(p)*.5/1000)*1000;if(N.fund<amt)return;N.fund-=amt;N.spent[pid]=(N.spent[pid]||0)+amt;if(p.rel!=null)p.rel=Math.min(100,p.rel+12);news(`The collective put ${money(amt)} behind ${p.n}. He's locked in.`)}
function tabNIL(){
  const N=nil(),me=T(S.user),R=me.roster.slice().sort((a,b)=>nilVal(b)-nilVal(a));
  return `<div class="panel" data-c="good"><div class="row" style="justify-content:space-between"><h3>💰 NIL collective</h3><span class="tag good">${money(N.fund)} available</span></div>
    <p class="muted" style="font-size:13px">Boosters add money as you win. Pay players to keep them happy (and away from the transfer portal). A big collective helps on the recruiting trail too: right now it's worth +${Math.round(nilBoost()*100)}% interest.</p></div>
  ${N.offers.length?`<div class="panel" data-c="amber"><h3>Brand offers</h3>${N.offers.map(o=>{const p=PL[o.pid];return p?`<div class="nilo"><div><b>${esc(o.brand)}</b> wants <b>${esc(p.n)}</b><span class="sub"> · ${money(o.amt)} · expires soon</span></div><div class="row"><button class="small-btn" data-act="nilYes" data-id="${o.id}">Accept</button><button class="small-btn" data-act="nilNo" data-id="${o.id}">Decline</button></div></div>`:""}).join("")}
    <p class="muted" style="font-size:13px">Deals make players happy, but teammates who are as good or better might get jealous.</p></div>`:""}
  <div class="panel"><h3>Player valuations</h3><div class="tw"><table class="tbl"><thead><tr><th>Player</th><th class="n">Value</th><th class="n">Earned</th><th class="n hm">Mood</th><th></th></tr></thead><tbody>
    ${R.map(p=>{const pay=Math.round(nilVal(p)*.5/1000)*1000,deals=(N.deals[p.id]||[]);return `<tr><td>${plink(p.id,p.n)} <span class="sub">${p.pos} · ${p.ovr}</span>${deals.length?`<div class="sub">${deals.map(d=>esc(d.brand)).join(", ")}</div>`:""}</td><td class="n">${money(nilVal(p))}</td><td class="n">${nilTotal(p)?money(nilTotal(p)):"—"}</td><td class="n hm">${p.rel!=null?Math.round(p.rel):"—"}</td>
      <td class="n"><button class="small-btn" data-act="nilPay" data-id="${p.id}" ${N.fund<pay?"disabled":""}>Pay ${money(pay)}</button></td></tr>`}).join("")}</tbody></table></div></div>`;
}

// ===================== PLAYER STORYLINES =====================
const ARC_T={walkon:"Walk-on dream",lastride:"The last ride",breakout:"Breakout season",comeback:"The comeback",thirty:"Chasing 30",revenge:"Revenge tour"};
function arcs(){
  if(isMP())return [];const u=S.user,t=T(u);if(S.arcs&&S.arcs.season===S.season&&S.arcs.team===u)return S.arcs.list;
  const R=t.roster,list=[],used=new Set(),add=(k,p,goal,txt)=>{if(p&&!used.has(p.id)){used.add(p.id);list.push({k,pid:p.id,st:"active",prog:0,goal,txt})}};
  const low=R.slice().sort((a,b)=>a.ovr-b.ovr)[0];add("walkon",low,8,`${low.n} is fighting for a scholarship. He needs real minutes in 8 games.`);
  const sr=R.filter(p=>p.yr===LASTYR()).sort((a,b)=>b.ovr-a.ovr)[0];if(sr)add("lastride",sr,1,`Senior ${sr.n}'s last ride. Can he get one more trip to the NCAA Tournament?`);
  const yg=R.filter(p=>p.yr<=1).sort((a,b)=>b.ovr-a.ovr)[0];if(yg)add("breakout",yg,12,`${yg.n} is a breakout candidate. Can he average 12 points a game?`);
  const st=R.slice().sort((a,b)=>b.ovr-a.ovr)[0];add("thirty",st,30,`${st.n} has never dropped 30. Is this the year?`);
  const rv=R.find(p=>(p.ex||[]).length);if(rv)add("revenge",rv,1,`${rv.n} transferred in from ${T(rv.ex[rv.ex.length-1]).name}. He wants to beat his old team.`);
  S.arcs={season:S.season,team:u,list};return list;
}
function arcDone(a,ok,msg){a.st=ok?"done":"failed";const p=PL[a.pid];news(`${ok?"📖":"💔"} ${ARC_T[a.k]}: ${msg}`);
  if(ok&&p){if(p.rel!=null)p.rel=Math.min(100,p.rel+10);post({h:"@CBBHypeHouse",n:"CBB Hype House",v:true,txt:`STORY OF THE YEAR? ${msg}`,tag:"Storyline",viral:Math.random()<.4,likes:clout(6),rep:[{h:`@${p.n.split(" ")[0]}${p.no}`,n:p.n,txt:pick(["Dreams do come true 🙏","Couldn't have done it without my brothers","Thank you God. Thank you coach."])},{h:pick(RFAN),n:"",txt:"Crying at a basketball game again 😭"}]})}}
function arcAfter(gm){
  if(isMP()||S.phase==="h2h")return;const u=S.user;if(gm.h!==u&&gm.a!==u)return;const L=S.lastGame,o=gm.h===u?gm.a:gm.h;if(!L)return;
  for(const a of arcs()){if(a.st!=="active")continue;const p=PL[a.pid];if(!p||!T(u).roster.includes(p)){a.st="failed";continue}const b=L.box[p.id];
    if(a.k==="walkon"&&b&&b.min>=240){a.prog++;if(a.prog>=a.goal)arcDone(a,true,`${p.n} earned his scholarship! The locker room mobbed him when coach told them.`)}
    if(a.k==="breakout"){const g=p.s.g;a.prog=g?Math.round(p.s.pts/g*10)/10:0;if(g>=15&&a.prog>=12)arcDone(a,true,`${p.n} has arrived: ${a.prog} points a game.`)}
    if(a.k==="thirty"&&b){a.prog=Math.max(a.prog,b.pts);if(b.pts>=30)arcDone(a,true,`${p.n} finally did it: ${b.pts} points against ${T(o).name}!`)}
    if(a.k==="revenge"&&(p.ex||[]).includes(o)){if(gm.winner===u)arcDone(a,true,`${p.n} beat his old team, ${T(o).name}${b?`, with ${b.pts} points`:""}. Revenge served.`);else{a.prog=-1}}
  }
  // A star coming back from a long injury becomes a storyline.
  for(const p of T(u).roster){if(p.inj>=3&&!arcs().some(a=>a.pid===p.id&&a.k==="comeback"))arcs().push({k:"comeback",pid:p.id,st:"active",prog:0,goal:15,txt:`${p.n} is out ${p.inj} games. Can he come back strong?`})}
  for(const a of arcs())if(a.k==="comeback"&&a.st==="active"){const p=PL[a.pid],b=p&&L.box[p.id];if(b&&b.pts>=15)arcDone(a,true,`${p.n} is BACK: ${b.pts} points in his return.`)}
}
function arcSeasonEnd(){if(!S.arcs||isMP())return;for(const a of S.arcs.list){if(a.st!=="active")continue;const p=PL[a.pid];if(a.k==="lastride"){if(S.ncaa&&S.ncaa.seed[S.user]!=null)arcDone(a,true,`${p?p.n:"Our senior"} got his last dance. ${T(S.user).name} are in the NCAA Tournament.`);else arcDone(a,false,`${p?p.n:"Our senior"}'s career ends without a tournament bid.`)}else a.st="failed"}}
function arcsCard(){
  const L=arcs();if(!L.length)return "";
  return `<div class="panel" data-c="amber"><h3>Storylines</h3><div class="arcs">${L.slice(0,5).map(a=>{const p=PL[a.pid];const pct=a.st==="done"?100:a.k==="walkon"?a.prog/a.goal*100:a.k==="breakout"?Math.min(100,a.prog/12*100):a.k==="thirty"?Math.min(100,a.prog/30*100):a.st==="active"?35:0;
    return `<div class="arc ${a.st}"><b>${a.st==="done"?"✅":a.st==="failed"?"❌":"📖"} ${esc(ARC_T[a.k])}</b><span class="sub">${esc(a.txt)}</span><div class="abar"><i style="width:${pct}%"></i></div>${a.k==="breakout"||a.k==="thirty"?`<span class="sub">${a.k==="breakout"?`${a.prog} ppg`:`Season high: ${a.prog}`}</span>`:a.k==="walkon"?`<span class="sub">${a.prog}/${a.goal} games</span>`:""}</div>`}).join("")}</div></div>`;
}

// ===================== REVENGE GAMES =====================
// Players remember the teams they left. Facing them, they play with something to prove.
function exMark(p,from){if(!p||from==null)return;p.ex=(p.ex||[]).concat(from).slice(-3)}
function revengeMoves(departed){
  for(const d of departed){if(!/transfer portal/i.test(d.why))continue;const p=PL[d.pid];if(!p)continue;const me=T(S.user);
    const C=S.teams.filter(t=>t.id!==S.user&&Math.abs(t.pres-me.pres)<=1.2);if(!C.length)continue;const t=pick(C);let j=-1,lo=999;t.roster.forEach((q,k)=>{if(q.pos===p.pos&&q.ovr<lo&&!q.star&&!q.emmett){lo=q.ovr;j=k}});if(j<0)continue;
    exMark(p,S.user);p.tr=true;p.no=freeNumber(t,p);t.roster[j]=p;d.to=t.id;d.why=`Transferred to ${t.name}`;}
}
function revengeSet(g){g.rev=null;for(const id of [g.home,g.away]){const o=opp(g,id);for(const p of T(id).roster)if(p.ex&&p.ex.includes(o)){(g.rev=g.rev||new Set()).add(p.id)}}}
function revengeAfter(gm){
  const c=GCTX;if(!c||S.phase==="h2h")return;const L=S.lastGame;
  for(const id of [c.u,c.o]){for(const p of T(id).roster){if(!p.ex||!p.ex.includes(id===c.u?c.o:c.u))continue;const b=L.box[p.id];if(!b)continue;
    const mineSide=id===c.u,won=mineSide?c.won:!c.won;
    if(b.pts>=16)post({h:SPORTS.bucket[0],n:SPORTS.bucket[1],v:true,txt:`REVENGE GAME: ${p.n} drops ${b.pts} on his old team${won?" and gets the W":""}. ${won?"😤":"Still came up short."}`,tag:"Revenge",likes:clout(4),rep:fanReplies(c,"revenge",3)});
    else if(!won)post({h:pick(RFAN),n:"",txt:`${p.n}'s revenge game: ${b.pts} points. ${T(id===c.u?c.o:c.u).abbr} fans are LOVING it 😂`,tag:"Revenge"})}}
}

// ===================== PRIME TIME TV =====================
const NETS=["CBN Prime","The Hoops Network","Big Stage Sports","NightCap Hoops"];
function tvFor(gm){
  if(!S||S.phase==="h2h"||!gm||(gm.h!==S.user&&gm.a!==S.user))return null;const h=hypeOf(gm);
  if(!(h>=65||(rankOf(gm.h)<=25&&rankOf(gm.a)<=25)||(gm.type==="ncaa"&&S.ncaa&&S.ncaa.round>=3)))return null;
  let x=0;for(const ch of gameKey(gm))x=(x*31+ch.charCodeAt(0))>>>0;return {net:NETS[x%NETS.length],time:gm.type==="ncaa"?"Prime time":["7:00 PM ET","9:00 PM ET","9:30 PM ET"][x%3]};
}
function tvAfter(gm){
  const tv=tvFor(gm);if(!tv||isMP())return;const won=gm.winner===S.user,P=prof();S.tv=S.tv&&S.tv.season===S.season?S.tv:{season:S.season,w:0,l:0};won?S.tv.w++:S.tv.l++;
  P.followers=Math.round(P.followers*(won?1.04:1));P.sent=clamp(P.sent+(won?2:-2),5,98);
  if(won){news(`📺 Prime-time win on ${tv.net}. Recruits all over the country were watching.`);growFans(null,.35)}
}
const tvBoost=()=>S&&S.tv&&S.tv.season===S.season&&!isMP()?Math.min(.04,S.tv.w*.01):0;

// ===================== TROPHY SHELF =====================
function ballAfter(gm){
  const c=GCTX;if(!c||!c.won||isMP())return;let t=null;
  if(c.bz)t=`Buzzer-beater vs ${c.op.abbr}`;else if(c.ro<=10)t=`Beat No. ${c.ro} ${c.op.name}`;else if(c.riv)t=`${c.riv} win`;else if(c.ot>=2)t=`${c.ot}OT thriller vs ${c.op.abbr}`;else if(gm.type==="ncaa")t=`NCAA win vs ${c.op.abbr}`;
  if(t){S.balls=(S.balls||[]).concat({t,y:S.season}).slice(-30)}
}
function trophyShelf(){
  const H=(S.history||[]).filter(h=>h.team===S.user||true),u=S.user,items=[];
  for(const h of S.history||[]){const r=h.result||"";if(h.champ===h.team)items.push({i:"🏆",c:"gold",t:"National Champions",y:h.season},{i:"🥅",c:"net",t:"Cut-down net",y:h.season});
    else if(/Final Four|National Championship/.test(r))items.push({i:"🏅",c:"silver",t:"Final Four",y:h.season});else if(/Elite Eight/.test(r))items.push({i:"🎖️",c:"bronze",t:"Elite Eight",y:h.season});
    if(h.confChamp)items.push({i:"🏆",c:"silver",t:`${CONFS[T(h.team).conf]} Tourney`,y:h.season});if(h.regChamp)items.push({i:"🛡️",c:"",t:"Reg. season title",y:h.season})}
  const stars=[...(S.alumni||[]),...T(u).roster].filter(p=>(p.aw||[]).some(a=>/All-American|Player of the Year/.test(a)));
  for(const p of stars.slice(-6))items.push({jersey:p,t:`${p.n}`,y:((p.aw||[]).find(a=>/All-American|Player of the Year/.test(a))||"").slice(0,4)});
  for(const x of heldTrophies())items.push({i:"🏆",c:"gold",t:x.n,y:`Since ${x.since}`});
  for(const b of (S.balls||[]).slice(-12))items.push({i:"🏀",c:"ball",t:b.t,y:b.y});
  const me=T(u);const rows=[];for(let i=0;i<Math.max(1,Math.ceil(items.length/6));i++)rows.push(items.slice(i*6,i*6+6));
  return `<div class="panel" data-c="amber"><h3>Trophy shelf</h3>${items.length?rows.map(r=>`<div class="shelf">${r.map(x=>`<div class="tro ${x.c||""}">${x.jersey?`<svg viewBox="0 0 60 64" width="54" aria-hidden="true"><path d="M14 4h32l12 10-7 10-5-3v40H14V21l-5 3-7-10z" fill="${me.c1}" stroke="${me.c2}" stroke-width="2"/><text x="30" y="44" text-anchor="middle" font-family="Chakra Petch,sans-serif" font-weight="700" font-size="18" fill="${me.c2}">${x.jersey.no}</text><path d="M20 52 q6 -6 12 0 q4 4 8 -2" stroke="#222" stroke-width="1.5" fill="none"/></svg>`:`<span class="ti2">${x.i}</span>`}<small>${esc(x.t)}</small><em>${esc(String(x.y||""))}</em></div>`).join("")}</div>`).join(""):'<p class="muted">Empty for now. Big wins, titles and All-Americans fill this shelf: game balls from top-10 wins, buzzer-beaters and rivalry wins, nets from championships, signed jerseys from your stars.</p>'}</div>`;
}

// ===================== TOURNAMENT CENTRAL =====================
function tourneyCentral(){
  const N=S.ncaa;if(!N||N.round==null)return "";const u=S.user,inT=N.seed[u]!=null,steps=[];
  for(let r=0;r<=6;r++){const gs=roundGames(r)||[];const g=gs.find(x=>x.h===u||x.a===u);if(r===0&&!g)continue;
    if(g){const o=g.h===u?g.a:g.h;steps.push({r,o,res:g.winner==null?"next":g.winner===u?"W":"L",sc:g.winner!=null?`${g.h===u?g.hs:g.as}-${g.h===u?g.as:g.hs}`:""})}else steps.push({r,o:null,res:"tbd"})}
  const lost=steps.some(s=>s.res==="L");
  const ups=[];for(let r=1;r<=6;r++)for(const g of roundGames(r)||[]){if(g.winner==null)continue;const l=g.winner===g.h?g.a:g.h,ws=N.seed[g.winner],ls=N.seed[l];if(ws-ls>=4)ups.push({r,w:g.winner,l,ws,ls,s:`${Math.max(g.hs,g.as)}-${Math.min(g.hs,g.as)}`})}
  const alive=(N.alive||[]).slice(),cind=alive.length?alive.slice().sort((a,b)=>N.seed[b]-N.seed[a])[0]:null;
  return `<div class="panel tcent" data-c="amber"><div class="row" style="justify-content:space-between"><h3>Tournament Central <span class="livedot" aria-hidden="true"></span></h3><span class="tag">${N.champ!=null?"Champion crowned":`${alive.length} teams left`}</span></div>
    ${inT?`<div class="path">${steps.map(s=>`<div class="pstep ${s.res}"><span class="eyebrow">${esc(NCAA_ROUNDS[s.r])}</span>${s.o!=null?`<b>(${N.seed[s.o]}) ${esc(T(s.o).abbr)}</b>`:"<b>—</b>"}<span>${s.res==="W"?`W ${s.sc}`:s.res==="L"?`L ${s.sc}`:s.res==="next"?"Next up":lost?"":"TBD"}</span></div>`).join("")}</div>
      <p class="sub">${lost?"Your run is over. The rest of March goes on.":N.champ===u?"🏆 You won it all!":`Your path: No. ${N.seed[u]} seed in the ${REGIONS[N.reg[u]]} Region.`}</p>`:'<p class="sub">You missed the field. Enjoy the chaos.</p>'}
    ${ups.length?`<h3>🚨 Upset alerts</h3><div class="ups">${ups.slice(-6).reverse().map(x=>`<div class="up"><b>(${x.ws}) ${esc(T(x.w).name)}</b> over (${x.ls}) ${esc(T(x.l).name)} <span class="sub">${x.s} · ${esc(NCAA_ROUNDS[x.r])}</span></div>`).join("")}</div>`:""}
    ${cind!=null&&N.champ==null&&N.seed[cind]>=7?`<p>👠 Cinderella watch: <b>(${N.seed[cind]}) ${esc(T(cind).name)}</b> is still dancing.</p>`:""}</div>`;
}

// ===================== FAN BASE MAP =====================
const REGS={pnw:["Pacific NW",120,95,46],west:["West Coast",95,270,62],mtn:["Mountain",270,210,52],plains:["Plains",455,215,52],tx:["Texas",440,415,58],mw:["Midwest",625,175,64],se:["Southeast",690,370,62],fl:["Florida",790,470,44],ma:["Mid-Atlantic",820,245,52],ne:["Northeast",880,120,50]};
const NBR={pnw:["west","mtn"],west:["pnw","mtn"],mtn:["pnw","west","plains","tx"],plains:["mtn","tx","mw"],tx:["plains","mtn","se"],mw:["plains","ma","ne","se"],se:["tx","mw","ma","fl"],fl:["se"],ma:["mw","se","ne"],ne:["ma","mw"]};
const CONF_REG=["se","mw","plains","se","ne","west","mtn","ma","se","mw","mw","ne","mw","ne","se", "se","se","ma","west","mtn","se","se","plains", "ne","mtn","se","ma","ne","mw","ne","tx"];
function homeReg(t){const n=t.name;
  if(/Texas|Houston|Baylor|TCU|SMU|Rice|UTEP|Prairie View|Lamar|UTSA|Stephen F/.test(n))return "tx";if(/Florida|Miami|UCF|FAU|FIU|Stetson|Jacksonville/.test(n))return "fl";
  if(/Oregon|Washington|Gonzaga|Portland|Seattle|Idaho|Montana/.test(n))return "pnw";if(/UCLA|USC|Stanford|California|San Diego|Santa Clara|Saint Mary|San Francisco|Loyola Marymount|Pepperdine|Fresno|San Jos|Long Beach|Hawai/.test(n))return "west";
  if(/Arizona|Utah|BYU|Colorado|New Mexico|Boise|Wyoming|Air Force|Nevada|UNLV/.test(n))return "mtn";if(/Penn|Villanova|Maryland|Georgetown|Virginia|VCU|George |Richmond|Pittsburgh|Duquesne|Delaware|La Salle|Saint Joseph/.test(n))return "ma";
  if(/UConn|Syracuse|St. John|Providence|Boston|Yale|Harvard|Seton|Rutgers|Princeton|Fordham|Rhode|Cornell|Columbia|Brown|Dartmouth|Iona|Siena|Marist|Manhattan|Fairfield|Quinnipiac|Niagara|Canisius|Rider|Monmouth|Saint Peter/.test(n))return "ne";
  return CONF_REG[t.conf]||"mw"}
function fans(){const u=S.user,t=T(u);if(!S.fans||S.fans.team!==u){const h=homeReg(t),F={};for(const k in REGS)F[k]=k===h?30+t.pres*8:(NBR[h]||[]).includes(k)?6+t.pres*2.5:1+t.pres*1.2;S.fans={team:u,home:h,f:F}}return S.fans}
function growFans(reg,amt){const F=fans();if(reg){F.f[reg]=Math.min(92,F.f[reg]+amt);return}for(const k in F.f)F.f[k]=Math.min(92,F.f[k]+amt*(k===F.home?1.5:(NBR[F.home]||[]).includes(k)?1.1:.7))}
function fanAfter(gm){if(isMP()||S.phase==="h2h")return;const u=S.user;if(gm.h!==u&&gm.a!==u)return;const c=GCTX,F=fans();
  if(gm.winner===u){growFans(F.home,.25);growFans(null,.06+(c&&c.ro<=25?.12:0)+(gm.type==="ncaa"?.3:0))}else growFans(null,-.03);
  const v=(S.feed||[]).filter(p=>p.mine&&p.viral&&p.k===dayKey()).length;if(v)growFans(pick(Object.keys(REGS)),1.5*v);}
const pipe=r=>!!(r&&S.fans&&S.fans.team===S.user&&S.fans.f[r]>=30);
function fanMapHTML(){
  if(isMP())return "";const F=fans(),me=T(S.user),tot=Object.values(F.f).reduce((a,b)=>a+b,0),P=Object.keys(REGS).filter(pipe);
  return `<div class="panel" data-c="blue"><div class="row" style="justify-content:space-between"><h3>Fan base map</h3><span class="tag">${Math.round(tot/Object.keys(F.f).length)}% national reach</span></div>
    <svg class="fanmap" viewBox="0 0 960 540" role="img" aria-label="Where your fans are">
      <path d="M60 120 Q120 40 260 70 L520 90 Q640 60 760 70 Q900 40 930 110 L900 200 Q880 260 860 300 L820 420 Q800 520 760 500 L700 430 Q600 470 520 470 L440 520 Q380 470 330 440 L200 400 Q120 380 70 300 Z" fill="rgba(110,210,255,.05)" stroke="rgba(110,210,255,.25)" stroke-width="2"/>
      ${Object.entries(REGS).map(([k,[n,x,y,r]])=>{const v=F.f[k],a=clamp(v/70,0.08,1);return `<g><circle cx="${x}" cy="${y}" r="${r}" fill="${me.c1}" fill-opacity="${a.toFixed(2)}" stroke="${pipe(k)?"#ffc350":"rgba(255,255,255,.25)"}" stroke-width="${pipe(k)?4:1.5}"/>
        <text x="${x}" y="${y-4}" text-anchor="middle" font-family="Chakra Petch,sans-serif" font-size="14" font-weight="700" fill="#fff">${esc(n)}</text><text x="${x}" y="${y+16}" text-anchor="middle" font-family="Chakra Petch,sans-serif" font-size="15" fill="#ffd06a">${Math.round(v)}%</text>
        ${k===F.home?`<text x="${x}" y="${y-r-6}" text-anchor="middle" font-size="18">🏠</text>`:""}</g>`}).join("")}
    </svg>
    <p class="muted" style="font-size:13px">Your fan share in each region grows with wins, big wins, prime-time TV, the tournament and viral moments. Regions at 30%+ (gold ring) become <b>recruiting pipelines</b>: recruits from there are more interested in you.${P.length?` Pipelines: ${P.map(k=>REGS[k][0]).join(", ")}.`:""}</p></div>`;
}
// Recruits now come from a region.
function prospectRegion(c){if(!c.rg)c.rg=pick(Object.keys(REGS));if(pipe(c.rg))c.chance=Math.min(.97,Math.round((c.chance+.03)*100)/100);return c}

// ===================== 1 · SOUND & HAPTICS =====================
// Everything is synthesized with Web Audio (no sound files). Muting is a per-device setting.
let AC=null;
const sndOn=()=>{try{return localStorage.getItem("cbb-sound")!=="off"}catch(e){return true}};
function sndToggle(){try{localStorage.setItem("cbb-sound",sndOn()?"off":"on")}catch(e){}if(sndOn())sndInit()}
function sndInit(){if(AC||typeof window==="undefined")return;try{const C=window.AudioContext||window.webkitAudioContext;if(C)AC=new C()}catch(e){AC=null}}
function noiseBuf(sec){const b=AC.createBuffer(1,AC.sampleRate*sec,AC.sampleRate),d=b.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;return b}
function sCrowd(sec,peak){if(!AC)return;const t=AC.currentTime,s=AC.createBufferSource(),f=AC.createBiquadFilter(),g=AC.createGain();s.buffer=noiseBuf(sec);f.type="bandpass";f.frequency.value=900;f.Q.value=.6;
  g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(peak,t+sec*.25);g.gain.exponentialRampToValueAtTime(.001,t+sec);s.connect(f).connect(g).connect(AC.destination);s.start(t);s.stop(t+sec)}
function sTone(type,freq,dur,vol,slide){if(!AC)return;const t=AC.currentTime,o=AC.createOscillator(),g=AC.createGain();o.type=type;o.frequency.setValueAtTime(freq,t);if(slide)o.frequency.exponentialRampToValueAtTime(slide,t+dur);
  g.gain.setValueAtTime(vol,t);g.gain.exponentialRampToValueAtTime(.001,t+dur);o.connect(g).connect(AC.destination);o.start(t);o.stop(t+dur)}
const buzz=ms=>{try{if(navigator.vibrate)navigator.vibrate(ms)}catch(e){}};
function sfx(k){
  if(!sndOn())return;sndInit();if(!AC)return;if(AC.state==="suspended")AC.resume().catch(()=>{});
  if(k==="swish")sTone("sine",1400,.12,.05,2200);
  else if(k==="squeak")sTone("triangle",2400,.08,.04,3200);
  else if(k==="dunk"){sTone("sine",90,.25,.35,45);sCrowd(1.4,.25);buzz(60)}
  else if(k==="roar"){sCrowd(1.8,.3);buzz(40)}
  else if(k==="horn"){sTone("square",230,1.1,.12);sTone("square",233,1.1,.08)}
  else if(k==="huge"){sCrowd(3.2,.45);sTone("square",230,1,.1);buzz([120,60,220])}
}
// Called from the live loop with what just happened.
function liveSound(W,bf){
  if(W.kind!=="user"&&W.kind!=="gotw"&&W.kind!=="h2h")return;const g=W.g,tot=g.score[g.home]+g.score[g.away];
  if(W.sTot!=null&&tot>W.sTot){const b=W.banner&&W.banner!==W.sB?W.banner:"";W.sB=W.banner;
    if(/BUZZER/i.test(b))sfx("huge");else if(/THROWS IT DOWN|DUNKS|SLAM/i.test(b))sfx("dunk");else if(b)sfx("roar");else sfx("swish")}
  else if(Math.random()<.04)sfx("squeak");
  W.sTot=tot;if(g.half!==W.sHalf){if(W.sHalf!=null)sfx("horn");W.sHalf=g.half}if(g.over&&!W.sEnd){W.sEnd=1;sfx(g.bzw?"huge":"horn")}
}

// ===================== 2 · BROADCAST BOOTH =====================
const CREWS={
  classic:{n:"Gus Bellamy & Dr. Ray Lyle",i:"🎙️",pbp:"Gus",an:"Ray",three:["BANG! From way downtown!","Bottom of the net!","Splash!"],dunk:["THROWS IT DOWN! Oh my!","With AUTHORITY!","Posterized!"],block:["REJECTED!","Get that outta here!","Not in my house!"],run:["This place is coming UNGLUED!","Momentum has completely shifted.","Timeout coming here, has to be."],close:["Here we go. Winning time.","You can't script this.","Nobody's leaving this building."],half:["That's the half. What a 20 minutes.","Let's catch our breath, folks."],end:["And that's your ballgame!","What a finish!","Ballgame!"]},
  hype:{n:"Dee Vincent & Kyle Ortiz",i:"🔥",pbp:"Dee",an:"Kyle",three:["ONIONS! He put ONIONS on it, baby!","Are you SERIOUS?! From the logo!","Bingo bango bongo!"],dunk:["SLAM JAM, THANK YOU MA'AM!","He took off from the FREE THROW LINE!","Somebody check on the rim!"],block:["Get that weak stuff out of here, baby!","SEND IT BACK!","He's a shot-blocking machine!"],run:["The crowd is going BANANAS!","This is March in November, baby!","Somebody call a timeout!"],close:["It's winning time, baby!","Grab your popcorn!","Unbelievable!"],half:["Halftime, and I'm losing my voice, baby!"],end:["Are you kidding me?! What a game, baby!","That's a W, baby!"]},
  calm:{n:"Mark Ellis & Jen Tran",i:"📻",pbp:"Mark",an:"Jen",three:["Three-pointer, good.","Knocks it down from the wing.","Nice shooting stroke."],dunk:["A two-handed slam.","Finishes strong at the rim.","Powerful finish."],block:["Blocked at the rim.","Great contest, and it's blocked.","Turned away."],run:["A big run here.","The momentum is with them.","That's a significant swing."],close:["We have a close one here.","This should be a good finish.","Every possession matters now."],half:["That's halftime. Interesting first half."],end:["That's the final.","And that will be the final."]},
  homer:{n:"Bucky Lyons (your radio guy)",i:"📣",pbp:"Bucky",an:"",three:["YES! YES! YES!","CASH MONEY!","THAT'S OUR GUY!"],dunk:["HAMMER TIME!","OH BABY! What a jam!","Somebody get the mop! He wiped the floor!"],block:["GET OUTTA HERE!","Not today, pal!","Swat team!"],run:["Our guys are ROLLING!","Can you feel it?!","Here we go!"],close:["Come on, guys. COME ON!","I can't watch. Somebody tell me what happens.","Stay calm, Bucky. Stay calm."],half:["Halftime! Grab a hot dog, folks!"],end:["WE WIN! WE WIN!","Sad night, folks. We'll get 'em next time."]}};
const crew=()=>CREWS[(S&&S.crew)||"classic"]||CREWS.classic;
function booth(W){
  const g=W.g,C=crew(),b=W.banner||"";let line=null,k=null;
  if(b&&b!==W.bkB){W.bkB=b;k=/three|from deep|from the wing|corner/i.test(b)&&!/miss/i.test(b)?"three":/THROWS IT DOWN|DUNKS|slam/i.test(b)?"dunk":/BLOCKS/i.test(b)?"block":/run/i.test(b)?"run":/FINAL/i.test(b)?"end":null}
  if(!k&&g.half>=2&&g.clock<=120&&Math.abs(g.score[g.home]-g.score[g.away])<=5&&!W.bkClose){W.bkClose=1;k="close"}
  if(!k&&g.half===2&&!W.bkHalf){W.bkHalf=1;k="half"}
  if(g.over&&!W.bkEnd){W.bkEnd=1;k="end"}
  if(k){line=pick(C[k]);W.bk={who:k==="half"&&C.an?C.an:C.pbp,txt:line}}
}
const boothHTML=W=>{if(W.kind==="h2h")return "";booth(W);const C=crew();return W.bk?`<div class="booth">${C.i} <b>${esc(W.bk.who)}:</b> "${esc(W.bk.txt)}" <button class="linkbtn" data-act="crewNext" style="margin-left:auto">${esc(C.n)} ▾</button></div>`:`<div class="booth sub">${C.i} ${esc(C.n)} on the call <button class="linkbtn" data-act="crewNext" style="margin-left:auto">Change crew ▾</button></div>`};

// ===================== 3 · REFEREE CREWS =====================
const REFS=[["Tight whistle","🦓","Calls everything. Lots of free throws.",1.28,1],["Let 'em play","🤼","Swallows the whistle. Physical game.",.74,1],["Home cooking","🏠","Somehow the home team gets every call.",1,1.25],["By the book","📘","Fair and consistent. You won't notice them.",1,1]];
const CHIEFS=["Earl Dunn","Ted Valdez","Mike Kowalski","Ray Thibodeaux","Gene Albright","Lou Pacheco","Hank Moreland","Bob Sizemore"];
function refFor(gm){if(!gm)return null;let x=7;for(const ch of `${gm.h}-${gm.a}-${gm.label}`)x=(x*33+ch.charCodeAt(0))>>>0;const r=REFS[x%REFS.length];return {style:r[0],i:r[1],d:r[2],foul:r[3],home:r[4],chief:CHIEFS[(x>>>3)%CHIEFS.length]}}
// Foul multiplier for the defending team on shooting plays.
function refFoul(g,d){const R=g.ref;if(!R)return ruleOn("fom")?1.12:1;let m=R.foul*(ruleOn("fom")?1.12:1);if(R.home!==1&&!g.neutral)m*=d===g.away?R.home:1/R.home;return m}

// ===================== 7 · COACH CONTRACTS =====================
function contract(){const t=T(S.user);if(!S.contract||S.contract.team!==S.user){const sal=Math.round((.4+t.pres*.9)*10)/10;S.contract={team:S.user,salary:sal,years:5,buyout:Math.round(sal*3*10)/10,earned:S.contract?S.contract.earned:0,talks:null}}return S.contract}
const mStr=v=>`$${v.toFixed(1)}M`;
function contractSeason(){ // each offseason: get paid, a year comes off, maybe the AD wants to talk
  if(isMP())return;const C=contract(),J=S.job,h=(S.history||[]).at(-1);
  if(S.off&&S.off.car&&S.off.car.fired){C.earned=Math.round((C.earned+C.buyout)*10)/10;news(`The school owes you your ${mStr(C.buyout)} buyout.`)}C.earned=Math.round((C.earned+C.salary)*10)/10;C.years=Math.max(0,C.years-1);
  const good=h&&h.team===S.user&&(h.seed||h.w>=22||J.sec>=75),lev=(S.off&&S.off.car&&S.off.car.offers||[]).length;
  if(good||C.years<=1){const raise=good?1+.12+lev*.06+(h&&h.champ===S.user?.4:0):1.03;C.talks={salary:Math.round(C.salary*raise*10)/10,years:good?6:3,buyout:Math.round(C.salary*raise*(good?4:2)*10)/10,lev,demanded:false}}else C.talks=null;
}
function contractAct(k){
  const C=contract(),T_=C.talks;if(!T_)return;
  if(k==="sign"){Object.assign(C,{salary:T_.salary,years:T_.years,buyout:T_.buyout,talks:null});S.job.sec=clamp(S.job.sec+5,0,100);news(`You signed a ${C.years}-year extension: ${mStr(C.salary)} a year, ${mStr(C.buyout)} buyout.`);post({h:pick(ANALYSTS)[0],n:"",v:true,txt:`Coach ${S.coach.name||T(S.user).abbr} gets paid: ${C.years} years, ${mStr(C.salary)} per year at ${T(S.user).name}.`,tag:"Contract",likes:clout(2)})}
  else if(k==="demand"&&!T_.demanded){T_.demanded=true;if(Math.random()<.35+T_.lev*.2){T_.salary=Math.round(T_.salary*1.2*10)/10;T_.buyout=Math.round(T_.buyout*1.3*10)/10;C.msg="The AD caved. Better offer on the table."}else{S.job.sec=clamp(S.job.sec-6,0,100);C.msg="The AD didn't love that. The offer stands, and your job security took a hit."}}
  else if(k==="pass"){C.talks=null;C.msg="You'll play out your current deal."}
}
function contractHTML(off){
  if(isMP())return "";const C=contract(),T_=C.talks;
  return `<div class="panel" data-c="good"><h3>Your contract</h3><div class="statgrid"><div><span class="big">${mStr(C.salary)}</span><span>Per year</span></div><div><span class="big">${C.years}</span><span>Years left</span></div><div><span class="big">${mStr(C.buyout)}</span><span>Buyout</span></div><div><span class="big">${mStr(C.earned)}</span><span>Career earnings</span></div></div>
    ${off&&T_?`<div class="ctalk"><b>📝 The AD wants to talk:</b> ${T_.years} years, ${mStr(T_.salary)} a year, ${mStr(T_.buyout)} buyout.${T_.lev?` (${T_.lev} other school${T_.lev>1?"s":""} called about you. That's leverage.)`:""}
      <div class="row"><button class="small-btn" data-act="cSign">Sign it</button>${T_.demanded?"":`<button class="small-btn" data-act="cDemand">Demand more</button>`}<button class="small-btn" data-act="cPass">Pass</button></div></div>`:""}
    ${C.msg&&off?`<p class="sub">${esc(C.msg)}</p>`:""}<p class="muted" style="font-size:13px">A big buyout makes the school think twice before firing you. Demanding more works best when other schools are calling.</p></div>`;
}
const buyoutShield=()=>S&&S.contract&&S.contract.team===S.user?(S.contract.buyout>=12?6:S.contract.buyout>=6?3:0):0;

// ===================== 8 · CONFERENCE MEDIA DAY =====================
function mediaDay(){
  const me=T(S.user),c=me.conf;if(S.mday&&S.mday.season===S.season&&S.mday.conf===c)return S.mday;const P=S.pre||buildPreseason();
  const order=S.teams.filter(t=>t.conf===c).sort((a,b)=>(P.exp[b.id]||0)-(P.exp[a.id]||0)).map(t=>t.id);
  const players=S.teams.filter(t=>t.conf===c).flatMap(t=>t.roster.map(p=>[p,t.id])).sort((a,b)=>b[0].ovr-a[0].ovr);
  const quotes=order.slice(0,6).filter(id=>id!==S.user).slice(0,3).map(id=>({id,q:mdQuote(T(id),order.indexOf(id)+1)}));
  return S.mday={season:S.season,conf:c,order,poy:players[0]&&{pid:players[0][0].id,tid:players[0][1]},team:players.slice(0,5).map(([p,id])=>({pid:p.id,tid:id})),quotes,ans:null,done:false};
}
const MDQ=["Where do you see this team finishing?","Who's the leader in your locker room?","What's the biggest question mark on your roster?","Are the predictions fair?"];
const MDA={bold:["We're winning this league. Write it down.","Picked where? Doesn't matter. We'll be at the top.","Predictions are for people who don't watch film."],humble:["We respect every team in this league. We'll take it one game at a time.","We have a lot to prove. That's fine with us.","It's a long season. Ask me in March."],shade:["Some teams in this league talk a lot. We'll see.","The coaches picked us low? Interesting. We'll remember.","Ask the team picked first how much pressure they feel."]};
function mediaDayCard(){
  if(isMP()||S.phase!=="regular"||S.day>0||S.results.length)return "";const M=mediaDay();if(M.done)return "";const me=T(S.user),pos=M.order.indexOf(S.user)+1,q=MDQ[S.season%MDQ.length];
  return `<div class="panel mday" data-c="blue"><div class="row" style="justify-content:space-between"><h3>🎤 ${esc(CONFS[me.conf])} Media Day</h3><button class="small-btn" data-act="mdDone">Close</button></div>
    <p>The league's coaches picked <b>${esc(me.name)}</b> to finish <b>${ordinal(pos)}</b> of ${M.order.length}.</p>
    <div class="grid2"><div><span class="eyebrow">Preseason poll</span><ol class="mdo">${M.order.map(id=>`<li class="${id===S.user?"me":""}">${badge(T(id))} ${esc(T(id).name)}</li>`).join("")}</ol></div>
    <div>${M.poy&&PL[M.poy.pid]?`<span class="eyebrow">Preseason Player of the Year</span><p><b>${esc(PL[M.poy.pid].n)}</b> <span class="sub">${esc(T(M.poy.tid).abbr)} · ${PL[M.poy.pid].pos}</span></p>`:""}
      <span class="eyebrow">Preseason all-conference</span><ul class="mdt">${M.team.filter(x=>PL[x.pid]).map(x=>`<li>${esc(PL[x.pid].n)} <span class="sub">${esc(T(x.tid).abbr)}</span></li>`).join("")}</ul>
      ${M.quotes.map(x=>`<blockquote class="trash"><p>"${esc(x.q)}"</p><cite>Coach ${esc(coachOf(T(x.id)).n)}, ${esc(T(x.id).abbr)}</cite></blockquote>`).join("")}</div></div>
    <h3>Your turn at the podium</h3><p class="pq">"${esc(q)}"</p>
    ${M.ans?`<p><b>You:</b> ${esc(M.ans)}</p>`:`<div class="pans">${[["bold","😤","Bold"],["humble","🙏","Humble"],["shade","😏","Throw shade"]].map(([k,i,n])=>`<button class="cpk" data-act="mdAns" data-k="${k}"><span>${i}</span>${n}</button>`).join("")}</div>`}</div>`;
}
function mdAnswer(k){const M=mediaDay();if(M.ans)return;M.ans=pick(MDA[k]);const me=T(S.user);
  post({h:"@"+pick(OUTLETS).replace(/\W/g,""),n:pick(OUTLETS),v:true,txt:`${CONFS[me.conf]} Media Day: Coach ${S.coach.name||me.abbr} (picked ${ordinal(M.order.indexOf(S.user)+1)}): "${M.ans}"`,tag:"Media Day",likes:clout(k==="humble"?1:2.5),rep:reactions("mine",{})});
  if(k==="bold"&&S.ss&&S.ss.team===S.user)S.ss.energy=Math.min(100,S.ss.energy+4);if(k==="shade"){const t=T(M.order[0]);if(t.id!==S.user&&isRivalCoach(t.id))addBeef(t,8)}}
function mediaDayEnd(){const M=S.mday;if(!M||M.season!==S.season||isMP())return;const cs=confStandings(M.conf).map(x=>x.id??x),fin=cs.indexOf(S.user)+1,pk=M.order.indexOf(S.user)+1;if(!fin||!pk)return;
  if(pk-fin>=3)news(`📈 Picked ${ordinal(pk)} at media day, finished ${ordinal(fin)}. Prove-them-wrong season.`);else if(fin-pk>=3)news(`📉 Picked ${ordinal(pk)} at media day, finished ${ordinal(fin)}. That will sting.`)}

// ===================== 10 · SUMMER FOREIGN TOUR =====================
const TOURS={italy:["🇮🇹 Italy","Two weeks in Rome and Milan against pro clubs. Big development gains.",8,1.2,3],bahamas:["🇧🇸 The Bahamas","Beach practices and a resort tournament. Players come back happy and close.",5,.5,10],australia:["🇦🇺 Australia","Long trip, tough pro teams. The biggest development boost.",11,1.8,2],japan:["🇯🇵 Japan","Tokyo tour with packed gyms. Great for development and your fan base.",9,1.2,4]};
function takeTour(k){
  const O=S.off,D=TOURS[k];if(!O||!D||O.tour||O.points<D[2])return;O.points-=D[2];const me=T(S.user),open=new Set(me.openSlots||[]);let w=0;const res=[];
  for(let i=0;i<3;i++){const ok=Math.random()<.45+(ovr(me)-75)*.02;if(ok)w++;res.push(ok)}
  me.roster.forEach((p,i)=>{if(open.has(i))return;const g=D[3]*(.6+Math.random()*.8)*clamp((97-p.ovr)/18,.1,1);p.ovr=clamp(Math.round(p.ovr+g),40,99);if(p.rel!=null)p.rel=Math.min(100,p.rel+D[4])});
  O.tour={k,w,res};if(k==="japan"&&typeof growFans==="function")growFans(null,.6);
  news(`${D[0]} tour: ${w}-${3-w} against pro teams. Returning players got better over the summer.`);
  post({h:`@${me.abbr}Hoops`,n:`${me.name} Basketball`,v:true,txt:`${D[0]} tour wrapped! ${w}-${3-w} vs pro teams. ${pick(["Memories for life. 🌍","The guys got better AND got closer.","Passports stamped, buckets made. ✈️"])}`,tag:"Tour",likes:clout(2),rep:[{h:pick(RFAN),n:"",txt:"Coach take me with you next time"},{h:`@${me.abbr}Nation`,n:"",txt:"Team photos are ELITE 📸"}]});
}
function tourHTML(){
  const O=S.off;if(!O||isMP())return "";
  return `<div class="panel" data-c="blue"><h3>✈️ Summer foreign tour</h3>${O.tour?`<p>${esc(TOURS[O.tour.k][0])}: went ${O.tour.w}-${3-O.tour.w} against pro teams (${O.tour.res.map(r=>r?"W":"L").join(" ")}). Your returning players came back better.</p>`
    :`<p class="muted" style="font-size:13px">Take your team overseas. It costs recruiting points, but returning players get better and happier. One trip per summer.</p><div class="schemes">${Object.entries(TOURS).map(([k,[n,d,c]])=>`<button class="scheme" data-act="tour" data-k="${k}" ${O.points<c?"disabled":""}><b>${esc(n)}</b><small>${esc(d)}</small><small class="up">${c} pts</small></button>`).join("")}</div>`}</div>`;
}

// ===================== 11 · COURT DESIGNER =====================
const WOODS={natural:["#d9a868","#c7904f","Natural maple"],light:["#ecd3a6","#dcbd88","Light maple"],dark:["#a8723f","#8d5d30","Dark walnut"],black:["#1d1f26","#16181e","Blackout"],gray:["#9aa0a8","#888e96","Stone gray"],team:[null,null,"Team color"]};
function courtStyle(home){
  const t=T(home),C=S&&S.court&&S.court.team===home?S.court:null;
  if(!C)return {wood:WOODS.natural[0],str:WOODS.natural[1],paint:t.c1,center:t.c1,logo:t.abbr,logoC:t.c2,base:"",line:"var(--court-line)",key:"nat"};
  const w=C.wood==="team"?[`color-mix(in srgb,${t.c1} 55%,#d9a868)`,`color-mix(in srgb,${t.c1} 65%,#a8723f)`]:WOODS[C.wood].slice(0,2);
  return {wood:w[0],str:w[1],paint:C.paint==="c2"?t.c2:C.paint==="none"?"transparent":t.c1,center:C.paint==="c2"?t.c2:t.c1,logo:C.logo||t.abbr,logoC:C.paint==="c2"?t.c1:t.c2,base:C.base||"",line:C.wood==="black"?"#e8ecf5":"var(--court-line)",key:`${home}-${C.wood}`};
}
function court(){const t=T(S.user);if(!S.court||S.court.team!==S.user)S.court={team:S.user,wood:"natural",paint:"c1",logo:t.abbr,base:t.name.toUpperCase()};return S.court}
function courtDesigner(){
  if(isMP())return "";const C=court(),t=T(S.user),others=S.teams.find(x=>x.id!==S.user);
  return `<div class="panel" data-c="amber"><h3>🎨 Court designer</h3>${courtSVG(S.user,others.id,[],{all:true})}
    <div class="cdes"><div><span class="eyebrow">Floor</span><div class="row">${Object.entries(WOODS).map(([k,[a,,n]])=>`<button class="uchip ${C.wood===k?"on":""}" data-act="cWood" data-k="${k}"><i style="background:${a||t.c1}"></i>${esc(n)}</button>`).join("")}</div></div>
      <div><span class="eyebrow">Paint</span><div class="row">${[["c1","Primary"],["c2","Secondary"],["none","No paint"]].map(([k,n])=>`<button class="uchip ${C.paint===k?"on":""}" data-act="cPaint" data-k="${k}"><i style="background:${k==="c1"?t.c1:k==="c2"?t.c2:"transparent"}"></i>${n}</button>`).join("")}</div></div>
      <div class="row"><label class="sub" for="cLogo">Center logo</label><input id="cLogo" class="nm" maxlength="6" value="${esc(C.logo)}" style="width:110px"><label class="sub" for="cBase">Baseline</label><input id="cBase" class="nm" maxlength="22" value="${esc(C.base)}" style="width:min(100%,220px)"></div></div>
    <p class="muted" style="font-size:13px">Your floor shows up in every home game you watch live.</p></div>`;
}

// ===================== 20 · FROM PLAYER TO COACH =====================
function mpLegendStart(tid){
  const D=S.mp&&S.mp.done;if(!D)return;const slot=S.slot;pickSlot=slot;newDynasty(tid);const yr=D.season+8;startSeason(yr);S.news=[];
  S.coach.name=D.name;S.legend={...D,school:tid};S.retired=[{n:D.name,no:D.no??1,season:D.season,team:tid}];
  S.alumni.push({id:-9,n:D.name,pos:D.pos||"G",no:D.no??1,ht:74,st:5,ovr:D.ovr,car:D.car||[],aw:D.aw||[],left:D.pick?`Drafted ${ordinal(D.pick)} overall`:"Played overseas",draft:D.pick?{y:D.season,round:D.pick<=30?1:2,pick:D.pick}:null,until:D.season});
  const me=T(tid);news(`${D.name} is back. The ${me.name} legend${D.pick?`, a former No. ${D.pick} pick,`:""} returns as head coach. His No. ${D.no??1} hangs in the rafters.`);
  post({h:"@HoopsCenterHQ",n:"Hoops Center",v:true,txt:`🚨 ${me.name} hire program legend ${D.name} as head coach. ${D.pts&&D.g?`He averaged ${f1(D.pts/D.g)} ppg in college.`:""}`,tag:"Hire",viral:true,likes:clout(20),rep:[{h:`@${me.abbr}Nation`,n:"",txt:"THE LEGEND IS HOME 😭❤️"},{h:pick(RFAN),n:"",txt:"Can he still hoop though? Asking for a friend"},{h:pick(ANALYSTS)[0],n:"",v:true,txt:"Recruits are going to love playing for a former star."}]});
  if(S.prof)S.prof.followers*=3;scrollTo(0,0);
}
function legendButtons(){const D=S.mp&&S.mp.done;if(!D)return "";return `<div class="panel" data-c="amber"><h3>🧢 Come back as a coach</h3><p>Years later, your old schools want you on the sideline. Start a new coaching dynasty with your jersey hanging in the rafters.</p><div class="row">${D.schools.map(id=>`<button class="btn" data-act="mpLegend" data-id="${id}">Coach ${esc(T(id).name)}</button>`).join("")}</div><p class="muted" style="font-size:13px">This replaces this save slot's career with the new dynasty.</p></div>`}

const MDB=["We like our group. Lot of new faces, lot of hungry guys.","The goal is the same every year: win this league.","Picked {pos}? We'll take it. Doesn't mean a thing in November.","We've got a chip on our shoulder this year.","{star} is the best player in this league. I'm not biased. Okay, I'm a little biased.","Ask me in March.","Our nonconference schedule is brutal on purpose. We want to be ready.","We were young last year. We're not young anymore.","Defense. That's the whole message this summer. Defense."];
function mdQuote(t,pos){const c=coachOf(t),star=t.roster.slice().sort((a,b)=>b.ovr-a.ovr)[0];const body=pick(MDB).replace("{pos}",ordinal(pos)).replace("{star}",star?star.n:"Our best guy");
  return `${Math.random()<.6?pick(COPEN[c.p]||COPEN.old)+" ":""}${body} ${pick(CCLOSE[c.p]||CCLOSE.old)}`.replace(/\s+/g," ").trim()}

// ===================== 2 · POSITION CHANGES =====================
// In the offseason, move up to two returning players one spot over (if their height fits).
const POS_NEXT={PG:["SG"],SG:["PG","SF"],SF:["SG","PF"],PF:["SF","C"],C:["PF"]};
const posFits=(p,pos)=>p.ht>=HT[pos][0]-2&&p.ht<=HT[pos][1]+2;
function posChange(pid,pos){
  const O=S.off,p=PL[pid];if(!O||!p||isMP()||(O.pchg||0)>=2||!(POS_NEXT[p.pos]||[]).includes(pos)||!posFits(p,pos))return;
  const from=p.pos;p.pos=pos;p.ovr=Math.max(40,p.ovr-1);p.pfrom=from;O.pchg=(O.pchg||0)+1;
  const me=T(S.user);if(me.depth){for(const k in me.depth)me.depth[k]=me.depth[k].filter(id=>id!==p.id)}
  news(`${p.n} is moving from ${POS_NAME[from].toLowerCase()} to ${POS_NAME[pos].toLowerCase()}. Expect a small learning curve.`);
}
function posChangeHTML(){
  const O=S.off;if(!O||isMP())return "";const me=T(S.user),open=new Set(me.openSlots||[]),left=2-(O.pchg||0);
  const R=me.roster.filter((p,i)=>!open.has(i)).sort((a,b)=>POS.indexOf(a.pos)-POS.indexOf(b.pos)||b.ovr-a.ovr);
  return `<div class="panel"><div class="row" style="justify-content:space-between"><h3>🔄 Position changes</h3><span class="tag">${left} left this summer</span></div>
    <p class="muted" style="font-size:13px">Move a returning player one spot over. His skills shift to fit the new role (a power forward rebounds more, a point guard handles more) and he loses 1 OVR while he learns it. His height has to fit.</p>
    <div class="tw"><table class="tbl"><tbody>${R.map(p=>`<tr><td>${plink(p.id,p.n)} <span class="sub">${p.pos} · ${htStr(p.ht)} · ${p.ovr}${p.pfrom?` · was ${p.pfrom}`:""}</span></td><td class="n">${(POS_NEXT[p.pos]||[]).map(q=>`<button class="small-btn" data-act="posChg" data-id="${p.id}" data-k="${q}" ${left<=0||!posFits(p,q)?"disabled":""} title="${posFits(p,q)?"":"Height doesn't fit"}">→ ${q}</button>`).join(" ")}</td></tr>`).join("")}</tbody></table></div></div>`;
}

// ===================== 11 · TV DEBATE SHOW =====================
const HOSTS=[["Rex Holloway","🔥"],["Tasha Grant","🎙️"]];
function debateTopics(){
  const u=S.user,me=T(u),r=record(u),rk=rankOf(u),sos=sosR(u),star=me.roster.slice().sort((a,b)=>b.ovr-a.ovr)[0],L=S.results.filter(g=>g.h===u||g.a===u).slice(-3),lost2=L.filter(g=>(g.h===u?g.hs:g.as)<(g.h===u?g.as:g.hs)).length>=2,c=S.coach.name?`Coach ${S.coach.name}`:"their coach",gp=Math.max(1,star.s.g);
  const T_=[];
  if(rk<=25&&sos>120)T_.push([`Is No. ${rk} ${me.name} a FRAUD?`,[`FRAUD. Who have they beaten? Their schedule is ranked ${sos}th! My barber's rec league is tougher!`,`Rex, they're ${r.w}-${r.l}. You beat who's on your schedule.`,`Wake me up when they win a real game. March will expose them!`,`And when they're in the Sweet 16, you'll be hiding under this desk.`]]);
  if(rk<=10&&!lost2)T_.push([`Are ${me.name} the best team in the country?`,[`Not even close. They're good, not great. I've seen this before.`,`They're ${r.w}-${r.l}, Rex. The numbers don't lie.`,`Numbers? I watch with my EYES. And my eyes see a second-round exit.`,`Your eyes said the same thing about last year's champion.`]]);
  if(lost2)T_.push([`What is WRONG with ${me.name}?`,[`Everything! The defense is soft, the offense is stuck, and ${c} looks lost!`,`It's two bad games. Every team hits a rough patch.`,`Rough patch? It's a SINKHOLE. Panic. Button. Time.`,`Calm down. They'll be fine by February.`]]);
  if(star.s.g>=5)T_.push([`Is ${star.n} overrated?`,[`OVERRATED. ${f1(star.s.pts/gp)} points a game against nobody. Put him on a real team!`,`He's one of the best players in the country and you know it.`,`I know a stat-padder when I see one.`,`You said that about every All-American ever.`]]);
  if(S.job.sec<45)T_.push([`Is ${c} on the hot seat?`,[`The seat isn't hot, it's ON FIRE. ${r.w}-${r.l}? At ${me.name}? Unacceptable!`,`Give the man time. Building a program takes years.`,`Time is up! Pack the boxes!`,`You'd fire your own mother after a bad game, Rex.`]]);
  if(isDem("kiff")||isDem("show"))T_.push([`Is ${c} good for college basketball?`,[`He's a CIRCUS. The outfits, the posts, the technicals. Coach your team!`,`He's the most entertaining coach in the sport. Ratings are up!`,`Ratings aren't wins!`,`They're ${r.w}-${r.l}. That's a lot of wins, Rex.`]]);
  if(!T_.length)T_.push([`Are ${me.name} for real this year?`,[`No. Next question.`,`Come on, they're ${r.w}-${r.l}. Give them some respect.`,`Respect is earned in March, not November!`,`Then I'll see you in March, Rex.`]]);
  return T_;
}
function debateAfter(){
  if(!S||S.phase!=="regular"||isMP()||S.day%7!==3)return;const k=`${S.season}-${S.day}`;if(S.debate&&S.debate.k===k)return;const [q,lines]=pick(debateTopics());
  S.debate={k,q,lines,resp:null};
  post({h:"@HotTakeHourTV",n:"Hot Take Hour",v:true,txt:`TODAY: ${q} 🔥 Rex Holloway vs Tasha Grant. Who's right?`,tag:"TV",likes:clout(3),rep:[{h:pick(RFAN),n:"",txt:"Rex is out of his mind again 😂"},{h:pick(RFAN),n:"",txt:"Tasha cooked him"},{h:`@${T(S.user).abbr}Nation`,n:"",txt:"Rex has hated us since 2009"}]});
}
function debateCard(){
  const D=S.debate;if(!D||isMP()||S.phase!=="regular"||!D.k.startsWith(String(S.season)))return "";
  return `<div class="panel debate" data-c="bad"><div class="row" style="justify-content:space-between"><h3>📺 Hot Take Hour</h3><span class="tag bad">LIVE</span></div><p class="dq">${esc(D.q)}</p>
    <div class="dlines">${D.lines.map((t,i)=>`<div class="dl ${i%2?"b":"a"}"><b>${HOSTS[i%2][1]} ${esc(HOSTS[i%2][0])}</b>${esc(t)}</div>`).join("")}</div>
    ${D.resp?`<p class="sub">${esc(D.resp)}</p>`:`<div class="row"><button class="small-btn" data-act="debate" data-k="laugh">😂 Laugh it off</button><button class="small-btn" data-act="debate" data-k="fire">🔥 Fire back at Rex</button><button class="small-btn" data-act="debate" data-k="ignore">🙈 Ignore it</button></div>`}</div>`;
}
function debateRespond(k){
  const D=S.debate;if(!D||D.resp)return;const me=T(S.user),P=typeof prof==="function"?prof():null;
  if(k==="ignore"){D.resp="You didn't take the bait.";return}
  const txt=k==="laugh"?pick(["Rex gonna Rex 😂","Somebody get Rex a box score. And a hug.","I'll send Rex a jersey. He looks cold."]):pick(["Rex, come say that at practice. Bring sneakers.","Rex has been wrong about us for years. See you in March.","Respectfully, Rex, you've never guarded anybody in your life."]);
  const viral=Math.random()<(k==="fire"?.35:.15)+(isDem("kiff")?.25:0);
  post({h:`@Coach${(S.coach.name||me.abbr).replace(/\W/g,"")}`,n:`Coach ${S.coach.name||me.abbr}`,v:true,mine:true,txt,tag:viral?"🔥 Viral":"You",viral,likes:clout(viral?20:2),rep:[{h:"@RexHolloway",n:"Rex Holloway",v:true,txt:k==="fire"?"Oh, he's MAD mad. I love it. Still a fraud.":"He's laughing now. We'll see in March."},...reactions("mine",{}).slice(0,3)]});
  if(P)P.sent=clamp(P.sent+(k==="fire"?2:1),5,98);if(k==="fire"&&S.ss&&S.ss.team===S.user)S.ss.energy=Math.min(100,S.ss.energy+3);
  D.resp=k==="fire"?"You fired back. Rex is going to talk about it for a week.":"You laughed it off. Fans loved it.";if(viral)D.resp+=" It went viral.";
}

// ===================== 12 · RIVALRY TRAVELING TROPHIES =====================
const TROPHIES=["The Golden Bucket","The Iron Hoop","The Old Oaken Rim","The Silver Whistle","The Hardwood Crown","The Bronze Sneaker","The Victory Bell","The Brass Basket","The Copper Cup","The Platinum Net","The Governor's Ball","The Hickory Stick","The Lantern","The Chalk Trophy","The Steel Backboard","The Granite Ball","The Orange Ball","The Old Scoreboard","The Ring of Honor","The Twine Trophy"];
function trophyName(riv){let x=0;for(const ch of riv)x=(x*31+ch.charCodeAt(0))>>>0;return TROPHIES[x%TROPHIES.length]}
function trophyHolder(riv){return S.rtro&&S.rtro[riv]?S.rtro[riv]:null}
function trophyNote(gm){
  const riv=rivalryOf(gm.h,gm.a);if(!riv||S.phase==="h2h")return;S.rtro=S.rtro||{};const old=S.rtro[riv],w=gm.winner;S.rtro[riv]={h:w,since:old&&old.h===w?old.since:S.season};
  const u=S.user;if((gm.h!==u&&gm.a!==u)||isMP())return;const name=trophyName(riv),me=T(u);
  if(w===u&&(!old||old.h!==u)){news(`🏆 ${name} is coming home! You won it back in ${riv}.`);post({h:`@${me.abbr}Nation`,n:`${me.name} Nation`,txt:`${name.toUpperCase()} IS COMING HOME 🏆😤`,tag:"Rivalry",viral:Math.random()<.4,likes:clout(6),rep:reactions("mine",{})})}
  else if(w===u)news(`🏆 ${name} stays with you. That's ${S.season-S.rtro[riv].since+1} season${S.season===S.rtro[riv].since?"":"s"} running.`);
  else if(old&&old.h===u)news(`💔 ${T(w).name} took ${name} back.`);
}
function trophyLine(gm){const riv=rivalryOf(gm.h,gm.a);if(!riv)return "";const H=trophyHolder(riv),n=trophyName(riv);return `<p class="tline">🏆 Playing for <b>${esc(n)}</b>${H?` · held by ${esc(T(H.h).name)} since ${seasonLabel(H.since)}`:" · up for grabs"}</p>`}
function heldTrophies(){const u=S.user;return Object.entries(S.rtro||{}).filter(([r,H])=>H.h===u).map(([r,H])=>({r,n:trophyName(r),since:H.since}))}

// ===================== 15 · ARENA NAMING RIGHTS =====================
const NAMERS=["Bolt Energy","Summit Bank","Apex Mobile","Velocity Motors","Northstar Insurance","Crestline Credit Union","Pinnacle Health","Ironclad Tools","Blue Harbor Airlines","Golden Grain Foods","Lumen Tech","Redline Auto Parts"];
function namingOffer(){const t=T(S.user);if(!S.nameOff||S.nameOff.season!==S.season||S.nameOff.team!==S.user)S.nameOff={season:S.season,team:S.user,brand:pick(NAMERS),pts:Math.round(4+t.pres*2+crowdOf(t)*.5),years:5};return S.nameOff}
const namingPts=()=>S&&S.naming&&S.naming.team===S.user&&S.naming.years>0?S.naming.pts:0;
function namingAccept(){
  const t=T(S.user),O=namingOffer();if(S.naming&&S.naming.team===S.user&&S.naming.years>0)return;
  S.naming={team:S.user,brand:O.brand,pts:O.pts,years:O.years,orig:t.arena};t.arena=`${O.brand} Arena`;
  if(S.ss&&S.ss.team===S.user)S.ss.energy=Math.max(5,S.ss.energy-12);if(S.prof)S.prof.sent=clamp(S.prof.sent-5,5,98);
  news(`${S.naming.orig} is now ${t.arena}. ${O.pts} extra recruiting points every offseason for ${O.years} years.`);
  post({h:`@${t.abbr}Students`,n:S.ss&&S.ss.team===S.user?S.ss.name:`${t.name} Students`,txt:`${t.arena}?? It will ALWAYS be ${S.naming.orig} to us. 😤`,tag:"Students",likes:clout(4),rep:[{h:pick(RFAN),n:"",txt:"Selling out. Literally."},{h:pick(RFAN),n:"",txt:"At least they'll have nice facilities lol"}]});
}
function namingBuyBack(){const t=T(S.user),N=S.naming;if(!N||N.team!==S.user||N.years<=0)return;t.arena=N.orig;N.years=0;if(S.prof)S.prof.sent=clamp(S.prof.sent+3,5,98);if(S.ss&&S.ss.team===S.user)S.ss.energy=Math.min(100,S.ss.energy+6);news(`You bought back the name. It's ${t.arena} again. The students threw a party.`)}
function namingSeason(){const N=S.naming;if(!N||N.team!==S.user||N.years<=0)return;N.years--;if(N.years===0){T(S.user).arena=N.orig;news(`The naming-rights deal expired. ${N.orig} is back.`)}}
function namingHTML(){
  if(isMP())return "";const N=S.naming&&S.naming.team===S.user&&S.naming.years>0?S.naming:null,O=namingOffer();
  return `<div class="panel" data-c="good"><h3>💰 Naming rights</h3>${N?`<p><b>${esc(T(S.user).arena)}</b> · ${N.pts} recruiting points every offseason · ${N.years} year${N.years>1?"s":""} left. Original name: ${esc(N.orig)}.</p><div class="row"><button class="small-btn" data-act="nameBack">Buy back the name</button></div>`
    :`<p><b>${esc(O.brand)}</b> wants to rename your arena <b>"${esc(O.brand)} Arena"</b>: <b>${O.pts} extra recruiting points</b> every offseason for ${O.years} years.</p><p class="muted" style="font-size:13px">Your students will hate it, and fan approval takes a hit.</p><div class="row"><button class="small-btn" data-act="nameYes">Sell the name</button></div>`}</div>`;
}

// ===================== 16 · DECEMBER TRANSFER WINDOW =====================
const DWIN=[7,8,9];
function dwin(){
  if(isMP()||S.phase!=="regular"||!DWIN.includes(S.day))return null;if(S.dwin&&S.dwin.season===S.season)return S.dwin;
  const me=T(S.user),avg=me.roster.reduce((a,p)=>a+p.ovr,0)/me.roster.length,pool=[];
  for(const t of S.teams){if(t.id===S.user)continue;for(const p of t.roster)if(p.yr>=1&&p.yr<=2&&p.ovr>=avg-6&&p.ovr<=avg+5&&!p.star&&!p.emmett&&!p.mp)pool.push([p,t.id])}
  const list=shuffle(pool).slice(0,5).map(([p,tid])=>({pid:p.id,from:tid,cost:Math.round(nilVal(p)*.6/1000)*1000,st:"open"}));
  // An unhappy player of yours may bolt.
  let left=null;const sad=me.roster.filter(p=>p.rel!=null&&p.rel<30&&!p.star).sort((a,b)=>a.rel-b.rel)[0];
  if(sad&&Math.random()<.6){const i=me.roster.indexOf(sad);me.roster[i]=newPlayer(sad.pos,50+Math.floor(Math.random()*6),0,2,null,me);left=sad.n;news(`${sad.n} left the program in the December window. He wasn't happy.`);S.alumni.push({id:sad.id,n:sad.n,pos:sad.pos,no:sad.no,ht:sad.ht,st:sad.st,ovr:sad.ovr,car:sad.car||[],aw:sad.aw||[],left:"Transferred mid-season",draft:null,until:S.season});buildPL()}
  return S.dwin={season:S.season,list,left,signed:0};
}
function dwinSign(pid){
  const W=dwin();if(!W||W.signed>=1)return;const x=W.list.find(y=>y.pid===pid&&y.st==="open"),p=PL[pid];if(!x||!p)return;const N=nil();if(N.fund<x.cost)return;
  const me=T(S.user),from=T(x.from),j=from.roster.indexOf(p);if(j<0)return;
  let k=-1,lo=999;me.roster.forEach((q,i)=>{if(q.pos===p.pos&&!q.star&&!q.mp&&q.ovr<lo){lo=q.ovr;k=i}});if(k<0)return;const out=me.roster[k];
  N.fund-=x.cost;exMark(p,from.id);exMark(out,me.id);p.tr=true;out.tr=true;p.no=freeNumber(me,p);out.no=freeNumber(from,out);me.roster[k]=p;from.roster[j]=out;x.st="signed";W.signed++;buildPL();
  news(`${p.n} transferred in from ${from.name} (${money(x.cost)} from the collective). ${out.n} went the other way.`);
  post({h:`@${p.n.split(" ")[0]}${p.no}`,n:p.n,txt:`New home. ${me.abbr} let's work 🙏`,tag:"Portal",likes:clout(2),rep:[{h:`@${me.abbr}Nation`,n:"",txt:"Welcome to the family!!"},{h:`@${from.abbr}Nation`,n:"",txt:"Traitor 😤"}]});
}
function dwinCard(){
  const W=dwin();if(!W)return "";const N=nil();
  return `<div class="panel" data-c="amber"><div class="row" style="justify-content:space-between"><h3>❄️ December transfer window</h3><span class="tag">Open ${DWIN.length} days · ${money(N.fund)} in the collective</span></div>
    ${W.left?`<p class="sub">${esc(W.left)} already left your program.</p>`:""}
    <p class="muted" style="font-size:13px">Sign one player who's eligible right away. He takes the spot of your lowest-rated player at his position, who goes the other way.</p>
    ${W.list.map(x=>{const p=PL[x.pid];return p?`<div class="nilo"><div>${plink(p.id,p.n)} <span class="sub">${p.pos} · ${p.ovr} OVR · ${YRS[p.yr]} · from ${esc(T(x.from).abbr)}</span></div>${x.st==="signed"?'<span class="tag good">Signed</span>':`<button class="small-btn" data-act="dwSign" data-id="${p.id}" ${W.signed||N.fund<x.cost?"disabled":""}>Sign · ${money(x.cost)}</button>`}</div>`:""}).join("")}</div>`;
}

// ===================== 21 · HOME-AND-HOME SERIES =====================
function hhOffers(){
  if(isMP()||!canEditSched())return [];if(S.hhOff&&S.hhOff.season===S.season)return S.hhOff.list;const u=S.user,me=T(u),seen=new Set(),list=[];
  for(let d=0;d<NC_DAYS&&list.length<4;d++){const cur=myPair(d);if(!cur||cur[2])continue;for(const o of shuffle(swapOptions(d))){const X=o.X;if(seen.has(X)||T(X).pres<me.pres-.6)continue;seen.add(X);list.push({X,d,home:cur[0]===u});break}}
  S.hhOff={season:S.season,list};return list;
}
function hhAccept(X){
  const o=(S.hhOff&&S.hhOff.list||[]).find(x=>x.X===X);if(!o||!canEditSched())return;doSwap(o.d,X);S.hh=(S.hh||[]).concat({opp:X,season:S.season+1,home:!o.home});o.done=true;
  news(`You signed a home-and-home with ${T(X).name}: ${o.home?"they visit you this year, you go there next year":"you visit them this year, they come to you next year"}.`);
}
function hhApply(){
  const due=(S.hh||[]).filter(x=>x.season===S.season&&!x.done);for(const x of due){x.done=true;
    // Best case: a day where you're already on the right side of the floor. Otherwise book it anywhere and flip the site.
    let day=-1;for(const strict of [true,false]){for(let d=0;d<NC_DAYS&&day<0;d++){const cur=myPair(d);if(!cur||cur[2]||strict&&(cur[0]===S.user)!==x.home)continue;if(swapOptions(d).some(o=>o.X===x.opp))day=d}if(day>=0)break}
    if(day<0)continue;doSwap(day,x.opp,true);const D=S.schedule[day],i=D.indexOf(myPair(day));if((D[i][0]===S.user)!==x.home)D[i]=[D[i][1],D[i][0],0];
    news(`Home-and-home, part two: ${x.home?`${T(x.opp).name} come to your place`:`you visit ${T(x.opp).name}`} this season.`)}
}
function hhHTML(){
  const L=hhOffers();if(!L.length)return "";const due=(S.hh||[]).filter(x=>x.season===S.season+1);
  return `<div class="panel" data-c="blue"><h3>🤝 Home-and-home offers</h3><p class="muted" style="font-size:13px">Sign a two-year series: one game this season, the return game next season at the other place. It's locked into next year's schedule.</p>
    ${L.map(o=>`<div class="nilo"><div>${badge(T(o.X))} <b>${esc(T(o.X).name)}</b> <span class="sub">${ovr(T(o.X))} OVR · ${o.home?"at your place this year":"at their place this year"}</span></div>${o.done?'<span class="tag good">Signed</span>':`<button class="small-btn" data-act="hhYes" data-id="${o.X}">Sign the series</button>`}</div>`).join("")}
    ${due.length?`<p class="sub">Coming next season: ${due.map(x=>`${x.home?"vs":"at"} ${esc(T(x.opp).name)}`).join(", ")}</p>`:""}</div>`;
}

// ===================== 23 · YOUR COACHES' POLL BALLOT =====================
function ballot(){
  if(!S.ballot||S.ballot.season!==S.season||S.ballot.week!==(S.apWeek||1)){const base=rankIds().slice(0,25);S.ballot={season:S.season,week:S.apWeek||1,order:base.slice(),sent:false}}return S.ballot;
}
function ballotMove(id,d){const B=ballot();if(B.sent)return;const i=B.order.indexOf(id),j=i+d;if(i<0||j<0||j>=B.order.length)return;[B.order[i],B.order[j]]=[B.order[j],B.order[i]]}
function ballotDrop(id){const B=ballot();if(B.sent)return;const i=B.order.indexOf(id);if(i<0)return;B.order.splice(i,1);(B.out=B.out||[]).push(id);const next=rankIds().find(x=>!B.order.includes(x)&&!B.out.includes(x));if(next!=null)B.order.push(next)}
function ballotAdd(id){const B=ballot();if(B.sent||B.order.includes(id))return;B.order.pop();B.order.push(id)}
function ballotSend(){const B=ballot();B.sent=true;B.prev=rankIds().slice(0,15);news("Your ballot is in. It counts in this week's poll.")}
// Called after the poll is voted, to count your ballot and let snubbed coaches react.
function ballotCount(pts){
  const B=S.ballot;if(!B||!B.sent||B.counted||B.season!==S.season)return;B.counted=true;B.order.forEach((id,k)=>{pts[id]=(pts[id]||0)+25-k});
}
function ballotReact(){
  const B=S.ballot;if(!B||!B.sent||B.reacted||!S.ap)return;B.reacted=true;
  const prev=B.prev||rankIds().slice(0,15),me=S.coach.name||T(S.user).abbr;
  for(let k=0;k<prev.length;k++){const id=prev[k];if(id===S.user)continue;const at=B.order.indexOf(id),t=T(id),c=coachOf(t);
    let txt=null;
    if(at<0)txt=`Heard Coach ${me} left No. ${k+1} ${t.name} off the ballot entirely. Interesting. 🧾`;
    else if(k<5&&at-k>=7)txt=`Coach ${me} had us at No. ${at+1}? We were No. ${k+1}. Saving that one for the locker room. 📌`;
    if(!txt)continue;
    post({h:coachHandle(t),n:`Coach ${c.n}`,v:true,txt,tag:"Poll",likes:clout(3),rep:[{h:pick(RFAN),n:"",txt:"The pettiness 😂"},{h:`@${t.abbr}Nation`,n:"",txt:"Disrespect noted"}]});if(isRivalCoach(id))addBeef(t,10);break}
}
function ballotHTML(){
  const B=ballot(),C=rankIds().slice(0,40).filter(id=>!B.order.includes(id)).slice(0,8);
  return `<div class="panel" data-c="amber"><div class="row" style="justify-content:space-between"><h3>🗳️ Your ballot · Week ${B.week}</h3>${B.sent?'<span class="tag good">Submitted</span>':""}</div>
    <p class="muted" style="font-size:13px">You're one of the voters. Reorder the top 25 and submit before the next poll comes out. Leave a top-15 team off and its coach will hear about it.</p>
    <div class="tw"><table class="tbl"><tbody>${B.order.map((id,i)=>`<tr class="${id===S.user?"me":""}"><td class="n">${i+1}</td><td>${badge(T(id))} ${esc(T(id).name)} <span class="sub">AP ${rankOf(id)<=25?rankOf(id):"NR"}</span></td>
      <td class="n">${B.sent?"":`<button class="small-btn" data-act="balMv" data-id="${id}" data-d="-1" ${i===0?"disabled":""}>▲</button> <button class="small-btn" data-act="balMv" data-id="${id}" data-d="1" ${i===B.order.length-1?"disabled":""}>▼</button> <button class="small-btn" data-act="balDrop" data-id="${id}">✕</button>`}</td></tr>`).join("")}</tbody></table></div>
    ${B.sent?"":`<p class="sub">Add instead: ${C.map(id=>`<button class="uchip" data-act="balAdd" data-id="${id}">${esc(T(id).abbr)}</button>`).join(" ")}</p><div class="row"><button class="btn" data-act="balSend">Submit ballot</button></div>`}</div>`;
}
// ===================== LIVE GAME SHOW: visuals and entertainment =====================
// Everything here is cosmetic and uses Math.random, never the game's seeded stream,
// so Head to Head stays deterministic. Only duels and props touch your own games (user games).
const cp=a=>a[Math.floor(Math.random()*a.length)];
const nowMs=()=>typeof performance!=="undefined"?performance.now():Date.now();
const lname=p=>p.n.split(" ").pop();
const userLive=W=>W.kind==="user"&&S.phase!=="h2h";
const BOX0={pts:0,fgm:0,fga:0,tpm:0,tpa:0,orb:0,drb:0,ast:0};
const boxOf=(g,p)=>g.box[p.id]||BOX0;
function starOf(g,id){return T(id).roster.slice().sort((a,b)=>b.ovr-a.ovr)[0]}
function leaderOf(g,id){let best=null,bp=-1;for(const p of T(id).roster){const b=g.box[p.id];if(b&&b.pts>bp){bp=b.pts;best=p}}return best}

// Called from the live loop after every possession.
function liveFx(W,bf){
  const g=W.g,h=g.home,a=g.away,t=nowMs();
  const X=W.x||(W.x={hs:0,as:0,ns:0,lc:0,half:1,hist:[[0,0,0]],tos:{[h]:4,[a]:4},toRun:null,lastBy:{},pair:{},pairLast:{},duels:0,miles:{},cool:-999,crowd:"idle",bench:{},tk:[]});
  const dh=g.score[h]-X.hs,da=g.score[a]-X.as,last=g.last?g.last.txt:"",ns=g.shots.length>X.ns;
  const madeShot=ns&&g.shots[g.shots.length-1][2],shotTeam=ns?g.shots[g.shots.length-1][3]:null;
  if(!X.celeb){X.celeb=1;try{const C=celebHome(W);if(C)tick17(W,"@"+C.n.replace(/\W/g,""),`Courtside tonight ${C.i} Let's go ${T(S.user).abbr}!`)}catch(e){}}
  X.hist.push([g.el,g.score[h],g.score[a]]);if(X.hist.length>120)X.hist.shift();
  // What kind of play was it?
  const dunk=/THROWS IT DOWN|DUNKS|slam/i.test(last),and=/AND ONE/i.test(last),bzr=/AT THE BUZZER/.test(last),block=/BLOCKS/.test(last),
    ft=/free throw|at the line|one-and-one|goes to the line/i.test(last),foul=/[Ff]oul/.test(last),tech=/TECHNICAL/i.test(last),scorer=dh>0?h:da>0?a:null;
  // 3 · camera zoom on the big ones
  if(bzr)fxZoom(W,scorer,"huge");else if(dunk&&(dh>0||da>0))fxZoom(W,scorer,"dunk");else if(and)fxZoom(W,scorer,"and1");else if(g.lc>X.lc&&g.half>=2&&g.clock<=300)fxZoom(W,scorer,"lead");
  // 5 · crowd
  const runFor=g.run.p>=6?g.run.t:null;
  X.crowd=bzr?"rock":ft&&!g.over?"signs":scorer===h&&(dunk||and||runFor===h||block)?"rock":scorer===a&&!g.neutral?(runFor===a?"away":"hush"):runFor===h?"rock":g.half>=2&&g.clock<=120&&Math.abs(g.score[h]-g.score[a])<=5?"tense":"idle";
  if(block&&!scorer)X.crowd=g.poss===h?"rock":"hush";
  // 14 · coaches and benches
  benchStep(W,{dunk,and,block,tech,foul,scorer,runFor});
  // 4 · fake timeouts when a run gets out of hand
  if(runFor&&g.run.p>=8&&!g.over){const vic=opp(g,runFor);if(X.toRun!==g.run.t+"@"+X.runStart&&X.tos[vic]>0){X.toRun=g.run.t+"@"+X.runStart;X.tos[vic]--;
    tick17(W,"@CBBonCourtside",`${T(vic).abbr} burn a timeout. ${T(runFor).abbr} on a ${g.run.p}-0 run 😮‍💨`);X.bench[vic]={c:"🗣️ Calls timeout and lights into the huddle",b:"😶 Bench quiet",t}}}
  if(!runFor)X.runStart=g.el;
  // 11 · stat graphics
  statGfx(W,{scorer});
  // 13 · in-game Courtside ticker
  if(dunk&&scorer)tick17(W,cp(RFAN),cp(["THAT DUNK 😳","HE GOT UP 🚀","Somebody check on the rim 💀","Posterized. Put him on a shirt.","My TV just shook 📺"]));
  else if(bzr)tick17(W,cp(RFAN),cp(["I'M ON THE FLOOR 😱","BUZZER. BEATER. 🚨","Turn the lights off, it's over"]));
  else if(block)tick17(W,cp(RFAN),cp(["GET THAT WEAK STUFF OUT 🚫","Not in this building!","Sent it to the 5th row"]));
  else if(foul&&Math.random()<.18)tick17(W,cp(RFAN),cp(["Refs are cooked tonight 🦓","That's a foul?? Brother 😭","Zebras need glasses 👓","Let them PLAY","Ref has money on this one 💸"]));
  else if(tech)tick17(W,cp(RFAN),cp(["TECH! It's getting spicy 🌶️","Tempers are flaring 🔥","Somebody hold him back"]));
  // 2nd list · trash-talk duels
  if(madeShot&&g.lsh&&(dh>=2||da>=2))duelStep(W,g.lsh,shotTeam);
  // 2nd list · props
  propCheck(W);
  // 12 · halftime show
  if(g.half===2&&X.half===1&&!g.over){X.half=2;X.htPts={};for(const id of [h,a])for(const p of T(id).roster)X.htPts[p.id]=boxOf(g,p).pts;
    W.ht=halftimeShow(W);if(W.kind!=="h2h")W.paused=true}
  if(g.half>2&&X.half<g.half){X.half=g.half;fxZoom(W,null,"ot");tick17(W,"@CBBonCourtside","WE'RE GOING TO OVERTIME 🍿")}
  // 15 · celebrations and Shot of the Night
  if(g.over&&!X.endDone){X.endDone=1;if(W.ht)W.ht.done=1;const w=g.score[h]>g.score[a]?h:a;
    if(g.bzw)W.cele="confetti";else if(W.stormed)W.cele="storm";else if(w===S.user&&(g.type==="ncaa"||g.type==="ctourn"))W.cele="confetti";
    W.sotn=shotOfNight(W)}
  X.hs=g.score[h];X.as=g.score[a];X.ns=g.shots.length;X.lc=g.lc;
  W.sc0=t;W.scS=g.trans?12:30;
}
function fxZoom(W,tid,k){const t=tid!=null?T(tid):null;W.zoom={t:nowMs(),c:t?t.c1:"#ffd34d",k}}
function fxApply(W){
  const wrap=app.querySelector&&app.querySelector(".courtwrap");if(!wrap)return;
  if(W.zoom&&W.zoom.t!==W.zApplied){W.zApplied=W.zoom.t;wrap.style.setProperty("--zc",W.zoom.c);wrap.classList.remove("zfx","zfx-big");void wrap.offsetWidth;wrap.classList.add(W.zoom.k==="huge"||W.zoom.k==="ot"?"zfx-big":"zfx")}
}

// ===================== 4 · TV SCOREBUG =====================
function scorebugHTML(W){
  const g=W.g,X=W.x||{tos:{}},side=id=>{const t=T(id),f=g.fouls[opp(g,id)],bon=f>=10?2:f>=7?1:0,to=X.tos?X.tos[id]??4:4;
    return `<div class="sb-t" style="--c:${t.c1};--c2:${t.c2}"><span class="sb-ab">${esc(t.abbr)}</span><span class="sb-sc num">${g.score[id]}</span>
      <span class="sb-meta"><span class="sb-to" aria-label="${to} timeouts left">${[0,1,2,3].map(i=>`<i class="${i<to?"on":""}"></i>`).join("")}</span><span class="sb-bon ${bon?"on":""}">${bon===2?"BONUS+":"BONUS"}</span></span>
      ${g.poss===id&&!g.over?'<span class="sb-pos" aria-label="Has the ball">◀</span>':""}</div>`};
  const per=g.over?"FINAL":g.clock<=0?"END":g.half<=2?["","1ST","2ND"][g.half]:periodName(g.half).toUpperCase();
  return `<div class="scorebug">${side(g.away)}<div class="sb-mid"><span class="sb-per">${esc(per)}</span><span class="sb-clk num">${g.over?"":mmss(g.clock)}</span>${g.over?"":`<span class="sb-shot num" title="Shot clock">${Math.round(W.scS||30)}</span>`}</div>${side(g.home).replace("◀","▶")}</div>`;
}
// The shot clock ticks between possessions. Purely for looks.
function shotClockTick(W){
  if(!W||W.paused||W.g.over||!W.sc0)return;const el=app.querySelector&&app.querySelector(".sb-shot");if(!el)return;
  const per=SPEED[W.speed]||420,v=Math.max(0,Math.ceil((W.scS||30)-(nowMs()-W.sc0)/per*16));if(el.textContent!==String(v)){el.textContent=v;el.classList.toggle("low",v<=5)}
}

// ===================== 5 · THE CROWD =====================
const CR_SIGNS=["SCOREBOARD","MISS IT!","AIRBALL","WHO ARE YOU?","OVERRATED","MOM SAYS HI","FREE THROWS ARE FREE","BRICK CITY","SIT DOWN","BOO","HOME COURT","DEFENSE!"];
function crowdHTML(W){
  const g=W.g,h=T(g.home),a=T(g.away),X=W.x||{},st=X.crowd||"idle";
  if(!W.crowdSeed){W.crowdSeed=Array.from({length:44},(_,i)=>({c:i>=38&&!g.neutral?2:g.neutral?(i%2?1:2):1,d:(Math.random()*.6).toFixed(2),s:(.85+Math.random()*.4).toFixed(2)}))}
  const heads=W.crowdSeed.map(x=>`<i class="${x.c===2?"aw":""}" style="--d:${x.d}s;--s:${x.s}"></i>`).join("");
  const signs=st==="signs"?`<div class="cr-signs">${[0,1,2].map(()=>`<span>${esc(cp(CR_SIGNS))}</span>`).join("")}</div>`:"";
  const lbl={rock:"🔊 The building is rocking",hush:"🤫 You could hear a pin drop",away:`📣 The ${a.abbr} fans are loud`,signs:"🪧 Signs up behind the basket",tense:"😬 Nobody's sitting down",idle:""}[st];
  return `<div class="crowd cr-${st}" style="--hc:${h.c1};--ac:${a.c1}" aria-hidden="true"><div class="cr-heads">${heads}</div>${signs}${lbl?`<span class="cr-l">${lbl}</span>`:""}</div>`;
}

// ===================== 14 · BENCH REACTIONS AND COACH ANIMATIONS =====================
const DEM_ACT={
  kiff:{up:["👋 Waves to the student section","😎 Points at the crowd and nods","🕶️ Adjusts his visor like he knew it"],dn:["🗣️ In the ref's ear","😤 Walks halfway onto the court","🙄 Laughs at the call"],calm:"😎 Leaning on the scorer's table"},
  ice:{up:["🧊 Arms folded. Not a flicker.","🧊 A single clap"],dn:["🧊 Arms folded","🧊 Writes something down"],calm:"🧊 Arms folded"},
  fiery:{up:["🔥 Fist pump at the bench","😤 Screaming 'THAT'S IT!'"],dn:["😤 Slams the clipboard","🗣️ Barking at the ref"],calm:"😠 Crouched on the sideline"},
  show:{up:["🕺 Hits a little dance move","🎤 Hypes up the crowd"],dn:["🎭 Clutches his chest","🙃 Shrugs for the cameras"],calm:"🎤 Working the crowd"},
  rock:{up:["🎸 Air guitar on the sideline","🤘 Horns up to the crowd"],dn:["🎸 Shakes his head","🤘 Tells the band to play louder"],calm:"🎸 Nodding to the pep band"},
  old:{up:["📼 Polite golf clap","📼 'That's how we drew it up'"],dn:["📼 Rolls up the program","📼 Yelling 'FUNDAMENTALS!'"],calm:"📼 Program rolled up in hand"},
  tac:{up:["🧠 Taps his temple","🧠 Nods at the whiteboard"],dn:["🧠 Drawing on the whiteboard","🧠 Signals a new set"],calm:"🧠 Studying the matchups"},
  strict:{up:["📏 Points at the passer","📏 Approving nod"],dn:["📏 Points at the bench","📏 Subs out all five"],calm:"📏 Hands on hips"},
  players:{up:["🤝 Chest bumps the bench","🤝 Hugs his point guard"],dn:["🤝 Claps it up: 'next play!'","🤝 Arm around a sub"],calm:"🤝 Talking with the bench"},
  motiv:{up:["📣 'LET'S GOOO!'","📣 Pumps up the bench"],dn:["📣 'We're fine! We're FINE!'","📣 Pep talk in the huddle"],calm:"📣 Clapping on every possession"},
  gamble:{up:["🎲 Rolls imaginary dice","🎲 'Let it fly!'"],dn:["🎲 Calls for the press","🎲 'Double down!'"],calm:"🎲 Pacing the sideline"},
  ceo:{up:["👔 Buttons his jacket","👔 Quick thumbs up"],dn:["👔 Checks his watch","👔 Calm word with an assistant"],calm:"👔 Arms crossed, very corporate"},
  lion:{up:["🦁 Roars at his bench","🦁 Fist to the chest"],dn:["🦁 Glares down the bench","🦁 Stomps the floor"],calm:"🦁 Prowling the sideline"},
  mind:{up:["🕵️ Smirks at the other bench","🕵️ Winks at the other coach"],dn:["🕵️ Whispers to an assistant","🕵️ Stares down the other coach"],calm:"🕵️ Watching the other bench"},
  dog:{up:["🐕 'Nobody believed in us!'","🐕 Leaps off the bench"],dn:["🐕 'Keep fighting!'","🐕 Claps through it"],calm:"🐕 On the edge of his seat"},
};
const GEN_ACT={up:["👏 Claps for his guys","🙌 Arms up","✊ Fist pump"],dn:["😩 Hands on his head","🗣️ Yelling instructions","🤷 Arms out at the ref"],calm:"🧍 Watching from the sideline"};
function benchStep(W,e){
  const g=W.g,X=W.x,t=nowMs();
  for(const id of [g.home,g.away]){
    const pool=id===S.user&&W.kind!=="h2h"&&S.coach&&DEM_ACT[S.coach.dem]||GEN_ACT;let c=null,b=null;
    const forUs=e.scorer===id,vsUs=e.scorer===opp(g,id);
    if(forUs&&(e.dunk||e.and))b=cp(["🙌 Bench on its feet!","🙌 Towels spinning on the bench","🤯 Bench losing its mind"]);
    else if(e.block&&g.poss===id)b="🙌 Bench up for the block!";
    else if(vsUs&&(e.dunk||e.and))b=cp(["🪑 Bench sits stunned","😶 Bench looking at the floor"]);
    if(forUs&&(e.dunk||e.and||e.runFor===id)&&Math.random()<.7)c=cp(pool.up);
    else if((vsUs&&e.runFor===opp(g,id))||(e.tech||e.foul)&&Math.random()<.35)c=cp(pool.dn);
    if(c||b)X.bench[id]={c:c||(X.bench[id]&&X.bench[id].c)||pool.calm,b:b||"",t};
    else if(X.bench[id]&&t-X.bench[id].t>9000)X.bench[id]={c:pool.calm,b:"",t};
  }
}
function benchHTML(W){
  const g=W.g,X=W.x||{bench:{}},side=id=>{const t=T(id),me=id===S.user&&W.kind!=="h2h",B=X.bench[id]||{},pool=me&&S.coach&&DEM_ACT[S.coach.dem]||GEN_ACT;
    const name=me?`Coach ${S.coach.name||t.abbr}`:W.kind==="h2h"?`${t.abbr} coach`:`Coach ${coachOf(t).n.split(" ").pop()}`;
    const av=me?`<span class="bn-av">${coachSVG((S.coach&&S.coach.look)||"zip",t,30)}</span>`:`<span class="bn-av bn-in" style="background:${t.c1};color:${t.c2}">${esc(t.abbr.slice(0,1))}</span>`;
    return `<div class="bn ${B.b?"pop":""}" style="--c:${t.c1}">${av}<div class="bn-tx"><b>${esc(name)}</b><span>${esc(B.c||pool.calm)}</span>${B.b?`<em>${esc(B.b)}</em>`:""}</div></div>`};
  return `<div class="bench">${side(g.away)}${side(g.home)}</div>`;
}

// ===================== 11 · LIVE STAT GRAPHICS =====================
function statGfx(W,e){
  const g=W.g,X=W.x,show=(h,s,id)=>{if(g.el-X.cool<25&&!/MATCHUP|RUN/.test(h))return false;X.cool=g.el;W.gfx={h,s,c:id!=null?T(id).c1:"#6ed2ff",t:nowMs()};return true};
  // Star matchup at the tip and to start the second half
  if((g.el<60&&!X.mu1)||(g.half===2&&g.clock<1150&&!X.mu2)){if(g.el<60)X.mu1=1;else X.mu2=1;const A=starOf(g,g.away),H=starOf(g,g.home);
    if(A&&H){W.gfx={h:"STAR MATCHUP",s:`${A.n} (${A.ovr}) vs ${H.n} (${H.ovr})${g.half===2?` · ${boxOf(g,A).pts} pts vs ${boxOf(g,H).pts} pts`:""}`,c:"#ffd34d",t:nowMs(),mu:[g.away,g.home]};X.cool=g.el;return}}
  // Runs over the last few minutes
  const H=X.hist,now=H[H.length-1];let best=null;
  for(let i=H.length-2;i>=0&&now[0]-H[i][0]<=330;i--){const dh=now[1]-H[i][1],da=now[2]-H[i][2];
    if(dh>=10&&da<=4&&(!best||dh-da>best.d))best={id:g.home,f:dh,o:da,d:dh-da};if(da>=10&&dh<=4&&(!best||da-dh>best.d))best={id:g.away,f:da,o:dh,d:da-dh}}
  if(best&&g.el-(X.runAt||-999)>200){X.runAt=g.el;show("RUN",`${T(best.id).name} on a ${best.f}-${best.o} run`,best.id);return}
  // Scoring milestones
  if(e.scorer!=null&&g.lsh){const p=PL[g.lsh]||T(e.scorer).roster.find(x=>x.id===g.lsh);if(p){const b=boxOf(g,p),m=b.pts>=30?30:b.pts>=20?20:b.pts>=15&&g.half===1?15:0;
    if(m&&(X.miles[p.id]||0)<m){X.miles[p.id]=m;const hp=X.htPts&&g.half>=2?b.pts-(X.htPts[p.id]||0):0;
      show(`${lname(p).toUpperCase()}: ${b.pts} PTS`,hp>=10?`${hp} pts in the 2nd half · ${b.fgm}-${b.fga} FG`:`${b.fgm}-${b.fga} FG · ${b.tpm} 3PM · ${b.orb+b.drb} reb`,e.scorer);return}}}
  // Team shooting at the under-8 media timeouts
  if(g.clock<480&&g.clock>360&&!X["mt"+g.half]){X["mt"+g.half]=1;const s=id=>{const ts=g.tstat[id];return `${T(id).abbr} ${ts.fga?Math.round(ts.fgm/ts.fga*100):0}% FG, ${ts.tpm}-${ts.tpa} 3PT`};show("BY THE NUMBERS",`${s(g.away)} · ${s(g.home)}`,null)}
}
function gfxHTML(W){
  const G=W.gfx;if(!G||nowMs()-G.t>5200)return "";
  return `<div class="gfx" style="--c:${G.c}" data-t="${G.t}"><b>${esc(G.h)}</b><span>${esc(G.s)}</span></div>`;
}

// ===================== 13 · COURTSIDE TICKER =====================
function tick17(W,h,txt){const X=W.x;if(!X)return;X.tk.unshift({h,txt});X.tk.length=Math.min(X.tk.length,8)}
function tickerHTML(W){
  const X=W.x;const items=[...(X?X.tk:[]),...(W.lv||[]).map(x=>({h:x.n||x.h,txt:x.txt}))].slice(0,7);if(!items.length)return "";
  const row=items.map(x=>`<span class="tk-i"><b>${esc(x.h)}</b> ${esc(x.txt)}</span>`).join("");
  return `<div class="ticker" aria-label="Courtside live"><span class="tk-l">COURTSIDE <i class="livedot"></i></span><div class="tk-w"><div class="tk-r" style="--n:${items.length}">${row}${row}</div></div></div>`;
}

// ===================== 2nd list · TRASH-TALK DUELS =====================
function duelStep(W,pid,tid){
  const g=W.g,X=W.x,o=opp(g,tid),q=X.lastBy[o];X.lastBy[tid]=pid;
  const D=W.duel;
  if(D&&!D.won){if(pid===D.a||pid===D.b){D.won=pid;const win=PL[pid]||T(tid).roster.find(p=>p.id===pid),lose=PL[pid===D.a?D.b:D.a];
      W.gfx={h:"DUEL WON",s:`${win.n} gets the last word on ${lose?lose.n:"his man"}`,c:T(tid).c1,t:nowMs()};
      tick17(W,cp(RFAN),`${lname(win)} just ENDED ${lose?lname(lose):"him"} 💀 Duel over.`);
      if(userLive(W)&&tid===S.user){g.xb=g.xb||{};g.xb[tid]={until:g.el+120,v:.007};tick17(W,`@${T(S.user).abbr}Nation`,`${lname(win)} won the duel and the whole team is feeding off it 🔋`)}
      X.bench[tid]={c:(X.bench[tid]||{}).c||"🙌",b:"🗣️ Bench is waving goodbye",t:nowMs()}}
    return}
  if(q==null||X.duels>=2)return;
  const key=pid<q?pid+"-"+q:q+"-"+pid;if(X.pairLast[key]===pid)return;X.pairLast[key]=pid;X.pair[key]=(X.pair[key]||0)+1;
  if(X.pair[key]>=4){X.duels++;X.pair[key]=-99;const A=PL[pid],B=PL[q];if(!A||!B)return;W.duel={a:pid,b:q,ta:tid,tb:o};
    W.gfx={h:"🔥 BEEF",s:`${A.n} and ${B.n} are going back and forth`,c:"#ff5a3c",t:nowMs()};fxZoom(W,null,"beef");
    tick17(W,`@${T(tid).abbr}Nation`,`${lname(A)} is COOKING ${lname(B)} right now 🍳`);tick17(W,`@${T(o).abbr}Nation`,`Nah ${lname(B)} owns ${lname(A)}. Watch. 👀`)}
}
// Draws a BEEF tag over both players on the floor.
function duelDraw(ctx,W,sx,sy){
  const D=W.duel;if(!D||D.won||!W.fl)return;for(const id of [D.a,D.b]){const c=W.fl.cur[id];if(!c)continue;
    ctx.font=`800 ${12*sx*1.4}px Chakra Petch, sans-serif`;ctx.textAlign="center";ctx.fillStyle="#ff5a3c";ctx.fillText("🔥 BEEF",c[0]*sx,(c[1]-30)*sy)}
}

// ===================== 2nd list · PROP TRACKER =====================
function propOpts(W){
  const g=W.g,u=S.user,o=opp(g,u),me=T(u),star=starOf(g,u),os=starOf(g,o),line=Math.round(128+Math.random()*24)+.5;
  return [
    {k:"star",t:`${star.n} scores 20+`,chk:()=>boxOf(g,star).pts>=20?1:0},
    {k:"over",t:`Over ${line} total points`,chk:()=>g.score[g.home]+g.score[g.away]>line?1:g.over?-1:0},
    {k:"thr",t:`${me.abbr} make 9+ threes`,chk:()=>g.tstat[u].tpm>=9?1:g.over?-1:0},
    {k:"hold",t:`Hold ${os.n} under 15`,chk:()=>boxOf(g,os).pts>=15?-1:g.over?1:0},
    {k:"lc",t:`8+ lead changes`,chk:()=>g.lc>=8?1:g.over?-1:0},
    {k:"dd",t:`Somebody gets a double-double`,chk:()=>{for(const id of [g.home,g.away])for(const p of T(id).roster){const b=boxOf(g,p),r=b.orb+b.drb;if([b.pts>=10,r>=10,b.ast>=10].filter(Boolean).length>=2)return 1}return g.over?-1:0}},
    {k:"win10",t:`${me.abbr} win by 10+`,chk:()=>g.over?(g.score[u]-g.score[o]>=10?1:-1):0},
    {k:"tech",t:`Somebody gets a technical`,chk:()=>g.tech&&Object.keys(g.tech).length?1:g.over?-1:0},
  ].sort(()=>Math.random()-.5).slice(0,6).map(x=>({...x,st:0}));
}
function propStart(W){W.pp=null} // pregame props removed
function propCheck(W){
  const P=W.pp;if(!P||!P.locked)return;for(const i of P.pick){const x=P.opts[i];if(x.st)continue;const r=x.chk();if(r){x.st=r;if(r===1){tick17(W,"@PropBetPaul",`✅ Your prop hit: ${x.t}`);W.propPing=nowMs()}}}
  if(W.g.over&&!P.paid){P.paid=1;const hits=P.pick.filter(i=>P.opts[i].st===1).length,me=T(S.user);P.hits=hits;
    if(hits){const f=Math.round(clout(.25)*hits*(hits===3?2:1));prof().followers+=f;P.gain=f}
    post({h:`@Coach${(S.coach.name||me.abbr).replace(/\W/g,"")}`,n:`Coach ${S.coach.name||me.abbr}`,v:true,mine:true,tag:"Props",likes:clout(hits===3?3:1),
      txt:hits===3?`Went 3 for 3 on my props tonight. Call me the oracle. 🔮`:hits?`${hits} for 3 on my props. Not bad.`:`0 for 3 on my props. Stick to coaching, I know. 😅`,
      rep:[{h:cp(RFAN),n:"",txt:hits===3?"Give this man a sportsbook 💰":hits?"Respectable":"LMAO 0-3 😭"}]})}
}
function propHTML(W){
  const P=W.pp;if(!P||(!P.locked&&W.g.el>0))return "";
  if(!P.locked)return `<div class="panel props" data-c="amber"><h3>🎯 Pick 3 props before tip-off</h3><p class="muted" style="font-size:13.5px">Each one you hit grows your following. Go 3 for 3 for double.</p>
    <div class="pp-grid">${P.opts.map((x,i)=>`<button class="pp-o ${P.pick.includes(i)?"on":""}" data-act="ppPick" data-i="${i}">${esc(x.t)}</button>`).join("")}</div>
    <div class="row"><button class="btn" data-act="ppLock" ${P.pick.length===3?"":"disabled"}>Lock props and tip off (${P.pick.length}/3)</button><button class="btn ghost" data-act="ppSkip">Skip</button></div></div>`;
  const ic=s=>s===1?"✅":s===-1?"❌":"⏳";
  return `<div class="props-row ${W.propPing&&nowMs()-W.propPing<2500?"ping":""}"><span class="pr-l">🎯 Props</span>${P.pick.map(i=>{const x=P.opts[i];return `<span class="pr-c s${x.st}">${ic(x.st)} ${esc(x.t)}</span>`}).join("")}${P.paid?`<span class="pr-c">${P.hits}/3${P.gain?` · +${P.gain.toLocaleString()} followers`:""}</span>`:""}</div>`;
}

// ===================== 12 · HALFTIME SHOW =====================
function halftimeShow(W){
  const g=W.g,h=T(g.home),a=T(g.away),d=g.score[g.home]-g.score[g.away],lead=d>0?h:d<0?a:null,trail=d>0?a:d<0?h:null;
  const L=leaderOf(g,lead?lead.id:g.home),C=crew();
  const take=lead?`${lead.name} up ${Math.abs(d)}. ${L?`${L.n} has ${boxOf(g,L).pts} and he's the difference so far.`:""} ${trail.name} ${Math.abs(d)>=12?"need a big run, and fast.":"are right there. One run and this flips."}`:`All square at the half. ${L?`${L.n} leads everybody with ${boxOf(g,L).pts}.`:""} Buckle up.`;
  const fan=cp(["Kyle from Accounting","a sophomore named Jess","Grandma Pat, age 81","a kid in a giant foam finger","a guy in a full banana suit","the band's tuba player"]);
  const evs=[
    ()=>{const hit=Math.random()<.09;if(hit)tick17(W,cp(RFAN),`${fan.toUpperCase()} JUST HIT FROM HALF-COURT 😱😱`);return {i:"🏀",h:"Half-court shot contest",t:`${fan} steps up for a year of free tuition... ${hit?"AND DRILLS IT! The place goes insane. That clip is going everywhere.":cp(["Front rim. So close.","Airball. The students let him hear it.","Off the backboard! Almost!"])}`}},
    ()=>({i:"💃",h:"Dance cam",t:cp(["A grandpa in a bucket hat wins the dance cam by a mile.","Two kids hit the griddy and the jumbotron loses its mind.","The opposing team's mascot gets caught dancing. Traitor.","A couple refuses to dance. The crowd boos until they do."])}),
    ()=>({i:"🎺",h:"Pep band",t:cp(["The pep band plays the fight song and the whole arena sings along.","The band covers a pop song and somehow it slaps.","Drumline battle with the visiting band. The home drums win."])}),
    ()=>({i:"🎭",h:"Mascot battle",t:cp(["The two mascots have a dance-off. It ends in a tackle. Nobody is hurt (probably).","The mascot attempts a trampoline dunk... and misses badly.","Mascot backflip. Sticks the landing. Standing ovation."])}),
  ];
  if(g.home===S.user&&S.ss&&S.ss.team===S.user)evs.push(()=>({i:"📣",h:S.ss.name,t:cp(["The student section does the slow clap that builds into a roar.","Students start a chant you can hear from the parking lot.","Every student is holding up a giant cutout of the head coach."])}));
  const ev=cp(evs)();
  return {take,crew:C.an||C.pbp,ev,done:false};
}
function halftimeHTML(W){
  const H=W.ht,g=W.g;if(!H||H.done||g.over)return "";const h=T(g.home),a=T(g.away);
  const pct=(m,n)=>n?Math.round(m/n*100)+"%":"–",row=(l,x,y)=>`<tr><td class="num">${x}</td><th>${l}</th><td class="num">${y}</td></tr>`,ts=id=>g.tstat[id];
  const ld=id=>{const p=leaderOf(g,id);if(!p)return "";const b=boxOf(g,p);return `<div class="ht-ld" style="--c:${T(id).c1}"><b>${esc(p.n)}</b><span>${b.pts} pts · ${b.orb+b.drb} reb · ${b.ast} ast</span></div>`};
  return `<div class="panel halftime" data-c="amber"><div class="ht-top"><span class="eyebrow">Halftime show</span><b class="num">${esc(a.abbr)} ${g.score[g.away]} · ${esc(h.abbr)} ${g.score[g.home]}</b></div>
    <div class="ht-lds">${ld(g.away)}${ld(g.home)}</div>
    <table class="ht-cmp"><thead><tr><td>${esc(a.abbr)}</td><th></th><td>${esc(h.abbr)}</td></tr></thead><tbody>
      ${row("FG",pct(ts(g.away).fgm,ts(g.away).fga),pct(ts(g.home).fgm,ts(g.home).fga))}${row("3PT",`${ts(g.away).tpm}-${ts(g.away).tpa}`,`${ts(g.home).tpm}-${ts(g.home).tpa}`)}${row("Rebounds",ts(g.away).reb,ts(g.home).reb)}${row("Turnovers",ts(g.away).to,ts(g.home).to)}</tbody></table>
    <div class="booth">🎙️ <b>${esc(H.crew)}:</b> "${esc(H.take)}"</div>
    <div class="ht-ev"><span>${H.ev.i}</span><div><b>${esc(H.ev.h)}</b><p>${esc(H.ev.t)}</p></div></div>
    <div class="row"><button class="btn" data-act="wHT">Start the second half ▶</button></div></div>`;
}

// ===================== 15 · CELEBRATIONS AND SHOT OF THE NIGHT =====================
function celeHTML(W){
  if(!W.cele)return "";const g=W.g,w=T(g.score[g.home]>g.score[g.away]?g.home:g.away);
  if(W.cele==="confetti"){if(!W.confetti)W.confetti=Array.from({length:46},(_,i)=>`<i style="left:${(Math.random()*100).toFixed(1)}%;--d:${(Math.random()*1.2).toFixed(2)}s;--r:${Math.round(Math.random()*360)}deg;background:${cp([w.c1,w.c2,"#ffd34d","#ffffff"])}"></i>`).join("");
    return `<div class="cele confetti" aria-hidden="true">${W.confetti}</div>`}
  if(!W.confetti)W.confetti=Array.from({length:34},(_,i)=>`<span style="left:${(Math.random()*100).toFixed(1)}%;--d:${(Math.random()*1.4).toFixed(2)}s">${cp(["🏃","🏃‍♀️","🙌","🕺","🏃‍♂️"])}</span>`).join("");
  return `<div class="cele storm" aria-hidden="true">${W.confetti}<b>COURT STORM</b></div>`;
}
function shotOfNight(W){
  const g=W.g;let best=null,bs=0;
  for(const l of g.log){if(!l.hl&&!/THROWS IT DOWN|DUNKS|BLOCKS/.test(l.txt))continue;const s=/AT THE BUZZER/.test(l.txt)?10:/take the lead/.test(l.txt)?7:/THROWS IT DOWN|DUNKS|slam/i.test(l.txt)?5:/AND ONE/.test(l.txt)?4:/BLOCKS/.test(l.txt)?4:/three/i.test(l.txt)&&!/miss/i.test(l.txt)?3:0;if(s>bs){bs=s;best=l}}
  return best?{t:best.t,txt:best.txt,s:bs}:null;
}
function sotnHTML(W){
  const S2=W.sotn;if(!S2||!W.g.over||W.kind==="h2h")return "";
  return `<div class="panel sotn" data-c="blue"><div class="row" style="justify-content:space-between"><h3>🎬 Shot of the Night</h3><span class="muted num">${esc(S2.t)}</span></div>
    <div class="sotn-play">${esc(S2.txt)}</div>
    ${userLive(W)?W.sotnPosted?'<p class="muted">Posted to Courtside ✅</p>':'<div class="row"><button class="btn ghost" data-act="sotnPost">Post the replay to Courtside</button></div>':""}</div>`;
}
function sotnPost(){
  const W=WATCH;if(!W||!W.sotn||W.sotnPosted)return;W.sotnPosted=1;const me=T(S.user),big=W.sotn.s>=7;
  post({h:`@Coach${(S.coach.name||me.abbr).replace(/\W/g,"")}`,n:`Coach ${S.coach.name||me.abbr}`,v:true,mine:true,tag:big?"🔥 Viral":"Highlight",viral:big,likes:clout(big?8:2),
    txt:`Shot of the Night 🎬 ${W.sotn.txt} Run it back.`,rep:[{h:"@SportsCenterCourt",n:"",txt:big?"Top play of the day. No debate. 🔝":"Certified highlight"},{h:cp(RFAN),n:"",txt:cp(["Rewatched it 40 times","I need this on a poster","The bench reaction 😂"])}]});
}

// ===================== 2 · SHOT ARCS AND THE HEAT MAP =====================
// Extra canvas layer: the flight path of the last shot, a swish ring or a clank, and the duel tags.
function fxDraw(ctx,W,sx,sy){
  const F=W.fl,b=F&&F.ball,t=nowMs();
  if(b&&b.from){const k=Math.min(1,(t-b.t0)/b.dur),col=b.made?"80,230,140":"255,95,95",age=t-b.t0-b.dur;
    if(age<900){ctx.save();ctx.setLineDash([6*sx,6*sx]);ctx.lineWidth=2.5*sx;ctx.strokeStyle=`rgba(${col},${age>0?Math.max(0,.9-age/1000):.9})`;ctx.beginPath();
      for(let i=0;i<=24;i++){const q=i/24*k,x=b.from[0]+(b.to[0]-b.from[0])*q,y=b.from[1]+(b.to[1]-b.from[1])*q-Math.sin(q*Math.PI)*60;i?ctx.lineTo(x*sx,y*sy):ctx.moveTo(x*sx,y*sy)}ctx.stroke();ctx.restore()}
    if(age>0&&age<700){const r=(10+age/700*34)*sx;ctx.beginPath();ctx.arc(b.to[0]*sx,b.to[1]*sy,r,0,6.28);ctx.lineWidth=3*sx;ctx.strokeStyle=`rgba(${col},${1-age/700})`;ctx.stroke();
      ctx.font=`800 ${15*sx*1.3}px Chakra Petch, sans-serif`;ctx.textAlign="center";ctx.fillStyle=`rgba(${col},${1-age/700})`;ctx.fillText(b.made?"SWISH":"CLANK",b.to[0]*sx,(b.to[1]-40-age/30)*sy)}}
  carrierRing(ctx,W,sx,sy);duelDraw(ctx,W,sx,sy);shotClockTick(W);ballTick(W);
}
function heatLayer(shots){
  const cell={};for(const [x,y,m] of shots){const k=Math.round(x/70)+":"+Math.round(y/70);const c=cell[k]||(cell[k]={x:0,y:0,n:0,m:0});c.x+=x;c.y+=y;c.n++;c.m+=m?1:0}
  const blobs=Object.values(cell).map(c=>{const p=c.m/c.n,hue=Math.round(p*130);return `<circle cx="${(c.x/c.n).toFixed(0)}" cy="${(c.y/c.n).toFixed(0)}" r="${Math.min(70,26+c.n*7)}" fill="hsl(${hue} 90% 50%)" opacity="${Math.min(.75,.35+c.n*.06).toFixed(2)}"/>`}).join("");
  return `<defs><filter id="heatblur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="18"/></filter></defs><g filter="url(#heatblur)">${blobs}</g>`;
}
function courtFx(W){
  const g=W.g;if(!W.heat)return courtSVG(g.home,g.away,g.shots);
  const s=courtSVG(g.home,g.away,g.shots,{all:true}),i=s.indexOf("<rect width=\"940\" height=\"500\""),j=i<0?-1:s.indexOf("/>",i);
  return j<0?s:s.slice(0,j+2)+heatLayer(g.shots)+s.slice(j+2);
}
function heatBtn(W){return `<button class="tab ${W.heat?"on":""}" data-act="wHeat">🔥 Heat map</button>`}

// ===================== 1 · PLAYERS THAT MOVE =====================
// Offense drifts and cuts, defenders shadow their man, the ball gets swung around between possessions.
function motionTarget(W,p,id,tg){
  const F=W.fl,g=W.g;if(W.paused||g.over)return tg;const t=nowMs()/1000,ph=(p.id%7)*.9;
  if(id===F.att){let x=tg[0]+Math.sin(t*1.3+ph)*20,y=tg[1]+Math.cos(t*1.1+ph*1.7)*20;
    if(F.cut===p.id&&t-F.cutT<1.3){const B=basketFor(g,id),q=Math.sin((t-F.cutT)/1.3*Math.PI)*.6;x+=(B.x+B.dir*40-x)*q;y+=(250-y)*q}
    if(F.scr===p.id&&t-F.cutT<1.3){const h=F.cur[F.ball&&F.ball.hold];if(h){x+=(h[0]-x)*.5;y+=(h[1]+24-y)*.5}}
    return [x,y]}
  const i=(g.lu[id]||[]).indexOf(p),O=(g.lu[F.att]||[])[i],oc=O&&F.cur[O.id];
  if(oc){const B=basketFor(g,F.att);return [oc[0]+(B.x-oc[0])*.22,oc[1]+(250-oc[1])*.22]}
  return tg;
}
function ballTick(W){
  const F=W.fl,g=W.g;if(!F||W.paused||g.over)return;const b=F.ball,t=nowMs();if(!b||b.from)return;
  if(!F.nx)F.nx=t+700;if(t<F.nx)return;F.nx=t+650+Math.random()*700;
  const L=g.lu[F.att]||[];if(L.length<2)return;const cand=L.filter(p=>p.id!==b.hold);const to=cp(cand);
  if(b.hold&&F.cur[b.hold])b.pf=[F.cur[b.hold][0]+12,F.cur[b.hold][1]-12];b.pt=t;b.hold=to.id;
  if(Math.random()<.45){const others=L.filter(p=>p.id!==to.id);F.cut=cp(others).id;F.scr=Math.random()<.5?cp(others).id:null;F.cutT=t/1000}
}
function holdPos(W,b){const F=W.fl,c=F.cur[b.hold],end=[c[0]+12,c[1]-12];if(!b.pf)return end;const k=Math.min(1,(nowMs()-b.pt)/280);if(k>=1){b.pf=null;return end}return [b.pf[0]+(end[0]-b.pf[0])*k,b.pf[1]+(end[1]-b.pf[1])*k]}
function carrierRing(ctx,W,sx,sy){
  const F=W.fl,b=F&&F.ball;if(!b||b.from||!b.hold||!F.cur[b.hold])return;const c=F.cur[b.hold],t=nowMs()/1000,r=(24+Math.sin(t*6)*3)*sx*1.2;
  ctx.beginPath();ctx.arc(c[0]*sx,c[1]*sy,r,0,6.28);ctx.lineWidth=2.5*sx;ctx.strokeStyle="rgba(255,195,80,.85)";ctx.shadowColor="rgba(255,195,80,.9)";ctx.shadowBlur=12*sx;ctx.stroke();ctx.shadowBlur=0;
}

// Court overlay: scorebug flash, stat graphics, celebrations.
function overlayHTML(W){
  const g=W.g;
  return `${gfxHTML(W)}${W.ht&&!W.ht.done&&!g.over?'<div class="ovl-big">HALFTIME</div>':""}${celeHTML(W)}`;
}

const ACT17={
  ppPick(d){const P=WATCH&&WATCH.pp;if(!P||P.locked)return;const i=+d.i,k=P.pick.indexOf(i);if(k>=0)P.pick.splice(k,1);else if(P.pick.length<3)P.pick.push(i)},
  ppLock(){const W=WATCH,P=W&&W.pp;if(!P||P.pick.length!==3||W.g.el>0)return;P.locked=true;W.paused=false;tick17(W,"@PropBetPaul",`Props are locked. Let's ride 🎯`)},
  ppSkip(){const W=WATCH;if(!W)return;W.pp=null;W.paused=false},
  wHT(){const W=WATCH;if(!W||!W.ht)return;W.ht.done=1;W.paused=false},
  wHeat(){const W=WATCH;if(!W)return;W.heat=!W.heat;W.cn=-1},
  sotnPost(){sotnPost()},
};
// ===================== BIGGER WORLD: town, families, films, player socials, rule changes, celebrity fans,
// playbook, analytics, retirement epilogue, plus the new frame (bottom bar, Next button, dashboard, team colors, badges).
const coachNm=()=>S.coach.name||T(S.user).abbr;
const myResults=()=>(S.results||[]).filter(r=>r.h===S.user||r.a===S.user);
const wonR=r=>(r.h===S.user)===(r.hs>r.as);
const oppOf=r=>r.h===S.user?r.a:r.h;
const scoreStr=r=>{const m=r.h===S.user?r.hs:r.as,o=r.h===S.user?r.as:r.hs;return `${m}-${o}`};
function hashN(s){let x=7;for(const ch of String(s))x=(x*31+ch.charCodeAt(0))>>>0;return x}
function streakNow(){const R=myResults();if(!R.length)return 0;const w=wonR(R[R.length-1]);let n=0;for(let i=R.length-1;i>=0&&wonR(R[i])===w;i--)n++;return w?n:-n}

// ===================== 1 · LIVING CAMPUS TOWN =====================
const TOWN_ITEMS={
  bar:{i:"🍺",t:()=>`A sports bar called The Sixth Man opens across from ${T(S.user).arena}.`,need:X=>X.pts>=12},
  coffee:{i:"☕",t:X=>`A coffee shop names a drink after ${X.star||"your star"}: the ${(X.star||"Star").split(" ").pop()} Latte.`,need:X=>X.pts>=20&&X.star},
  mural:{i:"🎨",t:()=>`A giant mural of Coach ${coachNm()} goes up downtown.`,need:X=>X.pts>=32||X.tw>=2},
  apts:{i:"🏢",t:()=>`New student apartments open. They're called "The Bracket."`,need:X=>X.pts>=45},
  hotel:{i:"🏨",t:()=>`A hotel opens just for the game-day crowds. It's sold out every weekend.`,need:X=>X.pts>=60},
  statue:{i:"🗿",t:()=>`A bronze statue of Coach ${coachNm()} now stands outside ${T(S.user).arena}.`,need:X=>X.champ},
  street:{i:"🛣️",t:()=>`Main Street is renamed Coach ${coachNm()} Way.`,need:X=>X.titles>=2||X.big>=6},
  billboard:{i:"🪧",bad:true,t:()=>`A highway billboard reads: FIRE COACH ${coachNm().toUpperCase()}.`},
  empty:{i:"🏚️",bad:true,t:()=>`Two storefronts on Main Street sit empty. The town feels it.`},
};
function town(){if(!S.town||S.town.team!==S.user)S.town={team:S.user,pts:0,items:[],log:[]};return S.town}
const townLvl=()=>{const X=S&&S.town&&S.town.team===S.user?S.town:null;return X?Math.min(6,Math.floor(Math.max(0,X.pts)/22)):0};
const townBoost=()=>S&&!S.mp?townLvl()*.006:0;
function townAdd(k){const X=town();if(X.items.some(x=>x.k===k))return;const I=TOWN_ITEMS[k],txt=I.t(X);X.items.push({k,t:txt,season:S.season});X.log.unshift(`${seasonLabel(S.season)}: ${txt}`);X.log.length=Math.min(X.log.length,30);news(`🏙️ ${txt}`)}
function townDrop(k){const X=town();const n=X.items.length;X.items=X.items.filter(x=>x.k!==k);if(X.items.length<n&&k==="billboard")news("🏙️ The FIRE THE COACH billboard came down.")}
function townSeason(rec,tw,champ){
  const X=town();const gain=rec.w-rec.l*.6+tw*3+(champ?15:0);X.pts=Math.max(0,X.pts+gain);
  const top=T(S.user).roster.slice().sort((a,b)=>(b.s.pts||0)-(a.s.pts||0))[0];X.star=top?top.n:X.star;X.tw=tw;X.champ=X.champ||champ;
  X.titles=(S.history||[]).filter(h=>h.team===S.user&&h.champ===S.user).length;X.big=(S.history||[]).filter(h=>h.team===S.user&&h.w>=22).length;
  for(const k in TOWN_ITEMS){const I=TOWN_ITEMS[k];if(!I.bad&&I.need(X))townAdd(k)}
  if(rec.w<rec.l){townAdd("empty");X.pts=Math.max(0,X.pts-4)}else{townDrop("empty");if(rec.w>=rec.l+6)townDrop("billboard")}
}
function townRound(){const s=streakNow();if(s<=-4||(S.job&&S.job.sec<30&&s<0))townAdd("billboard")}
function townSVG(){
  const X=town(),me=T(S.user),L=townLvl(),n=6+L*2,bad=X.items.some(x=>x.k==="empty");let x=0,b="";
  for(let i=0;i<n;i++){const w=34+hashN(me.abbr+i)%26,h=50+hashN(i+me.name)%60+L*14,lit=bad&&i%3===0?0:.85;
    b+=`<rect x="${x}" y="${200-h}" width="${w}" height="${h}" rx="2" fill="${i%2?me.c1:"#1b2440"}" opacity=".92"/>`;
    for(let wy=200-h+10;wy<190;wy+=14)for(let wx=x+6;wx<x+w-6;wx+=10)if(hashN(wx*7+wy)%5<4*lit)b+=`<rect x="${wx}" y="${wy}" width="5" height="7" fill="#ffd97a" opacity="${(.5+(hashN(wx+wy)%5)/10).toFixed(2)}"/>`;
    x+=w+4;if(x>560)break}
  const has=k=>X.items.some(i=>i.k===k);
  return `<svg class="townsvg" viewBox="0 0 600 220" role="img" aria-label="Your college town skyline"><defs><linearGradient id="tsky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1330"/><stop offset="1" stop-color="color-mix(in srgb,${me.c1} 35%,#0b1330)"/></linearGradient></defs>
    <rect width="600" height="220" fill="url(#tsky)"/>${b}<rect y="200" width="600" height="20" fill="#0a0e1c"/>
    ${has("statue")?`<text x="560" y="196" font-size="34">🗿</text>`:""}${has("billboard")?`<g><rect x="380" y="20" width="200" height="44" fill="#fff" stroke="#c22" stroke-width="3"/><text x="480" y="49" text-anchor="middle" font-weight="800" font-size="16" fill="#c22">FIRE COACH ${esc(coachNm().toUpperCase().slice(0,12))}</text></g>`:""}
    ${has("street")?`<g><rect x="20" y="150" width="120" height="22" fill="#1e7b3a"/><text x="80" y="166" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">COACH ${esc(coachNm().toUpperCase().slice(0,10))} WAY</text></g>`:""}</svg>`;
}
function townHTML(){
  const X=town(),L=townLvl(),me=T(S.user);
  return `<div class="panel" data-c="amber"><div class="row" style="justify-content:space-between"><h3>🏙️ ${esc(me.name)} town</h3><span class="tag amber">Town level ${L}/6</span></div>${townSVG()}
    <p class="muted" style="font-size:13.5px">The town grows when you win and sags when you lose. A bigger town helps recruiting (+${Math.round(townBoost()*100)}% right now).</p>
    ${X.items.length?`<div class="news">${X.items.map(i=>`<div>${TOWN_ITEMS[i.k].i} ${esc(i.t)}${TOWN_ITEMS[i.k].bad?' <span class="tag bad">Bad sign</span>':""}</div>`).join("")}</div>`:'<p class="muted">Nothing new in town yet. Win some games.</p>'}</div>`;
}

// ===================== 2 · GENERATIONAL FAMILIES =====================
function famRecord(departed){
  S.fam=S.fam||[];for(const d of departed||[]){if(d.ovr<74||!d.name)continue;const last=d.name.split(" ").pop();
    if(Math.random()<.45)S.fam.push({last,dad:d.name,pos:d.pos,ovr:d.ovr,yr:S.season,rel:"brother",due:S.season+2+Math.floor(Math.random()*3)});
    if(Math.random()<(d.ovr>=80?1:.5))S.fam.push({last,dad:d.name,pos:d.pos,ovr:d.ovr,yr:S.season,rel:"son",due:S.season+13+Math.floor(Math.random()*5)})}
  S.fam=S.fam.slice(-60);
}
function famInject(){
  const O=S.off;if(!O||!O.board||!O.board.length||S.mp)return;const due=(S.fam||[]).filter(f=>!f.used&&f.due<=S.season+1);if(!due.length)return;
  const f=due.sort((a,b)=>b.ovr-a.ovr)[0];f.used=true;const slot=O.board.find(b=>b.pos===f.pos)||O.board[0];
  const st=f.ovr>=86?5:f.ovr>=80?4:3,c=makeProspect(slot.pos,st);c.n=`${firstFor(f.last)} ${f.last}`;c.fam={rel:f.rel,dad:f.dad,yr:f.yr};c.chance=Math.min(.95,c.chance+.18);slot.cands.unshift(c);
  news(`👨‍👦 ${c.n}, the ${f.rel} of former ${T(S.user).abbr} player ${f.dad}, is on your recruiting board. He grew up wearing your jersey.`);
}
const famTag=c=>c&&c.fam?`<span class="tag amber" title="Family legacy">👨‍👦 ${c.fam.rel==="son"?"Son":"Brother"} of ${esc(c.fam.dad)}</span>`:"";
function famSigned(np,c){if(!c||!c.fam)return;np.fam=c.fam;const me=T(S.user);news(`👨‍👦 Legacy! ${np.n} signs with ${me.name}, just like his ${c.fam.rel==="son"?"dad":"big brother"} ${c.fam.dad}.`);
  post({h:`@${me.abbr}Nation`,n:`${me.name} Nation`,txt:`THE ${np.n.split(" ").pop().toUpperCase()} FAMILY IS BACK 😭 ${c.fam.dad}'s ${c.fam.rel} is officially one of us.`,tag:"Recruiting",likes:clout(2)})}

// ===================== 3 · PROGRAM DOCUMENTARY =====================
function makeFilm(rec,tw,champ){
  const u=S.user,me=T(u),R=myResults(),N=S.ncaa,seed=N&&N.seed[u];
  const worthy=champ||tw>=3||rec.w>=27||(seed>=9&&tw>=2);if(!worthy||!R.length)return;
  const wins=R.filter(wonR),losses=R.filter(r=>!wonR(r)),q=r=>netOf(oppOf(r));
  const best=wins.slice().sort((a,b)=>q(a)-q(b))[0],worst=losses.slice().sort((a,b)=>q(b)-q(a))[0];
  const riv=R.find(r=>rivalryOf(r.h,r.a)),march=R.filter(r=>r.type==="ncaa"),elim=march.find(r=>!wonR(r));
  const nemesis=(()=>{const c={};for(const r of losses)c[oppOf(r)]=(c[oppOf(r)]||0)+1;const k=Object.keys(c).sort((a,b)=>c[b]-c[a])[0];return k!=null?T(+k):null})();
  const villain=elim?T(oppOf(elim)):nemesis;
  const title=champ?cp([`${me.name}: Cutting Down the Nets`,`One Shining ${me.abbr}`,`Thirty-Five Days to Glory`]):seed>=9&&tw>=2?cp([`Glass Slipper: The ${me.name} Story`,`Nobody Picked Us`]):tw>=4?`So Close: ${me.name}'s Final Four`:tw>=3?`The Road to the Elite Eight`:`${rec.w} Wins: The ${me.abbr} Machine`;
  const D=DEMEANOR[S.coach.dem],quote=D?cp(D.q):cp(["We just kept showing up. That's the whole secret.","I'll remember this group for the rest of my life.","Nobody outside that locker room believed. That was fine with us."]);
  const ch=[];
  ch.push({h:"The Beginning",t:`${me.name} opened the season ${R[0]?`${wonR(R[0])?"with a win":"with a loss"} against ${T(oppOf(R[0])).name}, ${scoreStr(R[0])}`:""}. Nobody knew what was coming.`});
  if(best)ch.push({h:"The Statement",t:`The night everybody noticed: a ${scoreStr(best)} win over ${T(oppOf(best)).name}.`});
  if(worst)ch.push({h:"The Fall",t:`Then came ${T(oppOf(worst)).name}. A ${scoreStr(worst)} loss that nobody in the building will forget. The film shows the silent bus ride home.`});
  if(riv)ch.push({h:"The Rivalry",t:`${rivalryOf(riv.h,riv.a)}: ${wonR(riv)?"they won it":"they lost it"}, ${scoreStr(riv)}. The student section still talks about it.`});
  if(march.length)ch.push({h:"March",t:march.map(r=>`${wonR(r)?"Beat":"Lost to"} ${T(oppOf(r)).name} ${scoreStr(r)}`).join(" · ")});
  ch.push({h:"The Ending",t:champ?`Confetti. Nets. Tears. ${me.name} are national champions.`:elim?`It ended against ${T(oppOf(elim)).name}. The last shot of the film is the locker room, and Coach ${coachNm()} saying nothing at all.`:`${rec.w}-${rec.l}. A season people will measure the next ones against.`});
  S.films=(S.films||[]).concat({season:S.season,team:u,title,rec:`${rec.w}-${rec.l}`,result:champ?"National Champions":N&&N.seed[u]!=null?ncaaResult(u):"",villain:villain?villain.name:null,quote,ch,c1:me.c1,c2:me.c2}).slice(-12);
  news(`🎬 A documentary about your season is out: "${title}." Find it in the Film library.`);
  post({h:"@CBBFilms",n:"Hoops Films",v:true,txt:`Our new documentary "${title}" drops tonight. The ${me.abbr} locker room like you've never seen it. 🎬`,tag:"Film",likes:clout(3)});
}
function filmsHTML(){
  const F=(S.films||[]).slice().reverse();if(S.filmView!=null){const f=(S.films||[])[S.filmView];if(f)return filmView(f)}
  return `<div class="panel" data-c="blue"><h3>🎬 Film library</h3>${F.length?`<div class="posters">${F.map(f=>`<button class="poster" data-act="film" data-i="${S.films.indexOf(f)}" style="--c1:${f.c1};--c2:${f.c2}"><span class="pz-s">${seasonLabel(f.season)}</span><b>${esc(f.title)}</b><span class="pz-r">${esc(f.rec)}${f.result?` · ${esc(f.result)}`:""}</span></button>`).join("")}</div>`:'<p class="muted">Documentaries get made about special seasons: a title, a deep March run, a 27-win year or a Cinderella story. Make one happen.</p>'}</div>`;
}
function filmView(f){
  return `<div class="film" style="--c1:${f.c1};--c2:${f.c2}"><div class="film-top"><span class="eyebrow">A Hoops Films documentary · ${seasonLabel(f.season)}</span><h2>${esc(f.title)}</h2><span class="muted">${esc(f.rec)}${f.result?` · ${esc(f.result)}`:""}</span></div>
    ${f.ch.map((c,i)=>`<div class="film-ch" style="--d:${i*.25}s"><span class="fc-n">Chapter ${i+1}</span><b>${esc(c.h)}</b><p>${esc(c.t)}</p></div>`).join("")}
    <blockquote class="film-q">"${esc(f.quote)}"<span>Coach ${esc(coachNm())}</span></blockquote>
    ${f.villain?`<p class="muted">Villain of the film: <b>${esc(f.villain)}</b></p>`:""}
    <div class="row"><button class="btn ghost" data-act="film" data-i="">← Back to the library</button></div></div>`;
}

// ===================== 14 · PLAYER SOCIAL ACCOUNTS =====================
const pHandle=p=>"@"+p.n.replace(/[^A-Za-z]/g,"")+(p.no!=null?p.no:"");
function socialAfter(){
  const L=S.lastGame;if(!L||S.mp||S.phase==="h2h")return;const key=`${S.season}-${L.home}-${L.away}-${L.score[L.home]}-${L.score[L.away]}`;if(S.socKey===key)return;S.socKey=key;
  const u=S.user,me=T(u),o=L.home===u?L.away:L.home,w=L.score[u]>L.score[o],pts=p=>(L.box[p.id]||{}).pts||0,min=p=>(L.box[p.id]||{}).min||0;
  const top=me.roster.slice().sort((a,b)=>pts(b)-pts(a))[0];
  if(top&&pts(top)>=24&&Math.random()<.75)post({h:pHandle(top),n:top.n,txt:w?cp([`${me.abbr} vs everybody 😤`,`Not done yet. 🏀`,`Locked in. ${pts(top)} for the squad.`,`God is good. On to the next one 🙏`]):cp([`I'll take that one on me. We'll be back.`,`Back in the gym tonight.`]),tag:"Player",likes:clout(1.5),rep:[{h:`@${me.abbr}Nation`,n:"",txt:"HIM 🐐"},{h:cp(RFAN),n:"",txt:w?"Different breed":"Respect the accountability"}]});
  else if(!w&&Math.random()<.35){const p=cp(me.roster.filter(q=>min(q)>15));if(p)post({h:pHandle(p),n:p.n,txt:cp(["We'll be back. 🤝","Lock in. All of us.","Tough one. Proud of my brothers though."]),tag:"Player",likes:clout(.8)})}
  const sad=me.roster.filter(p=>(p.rel??60)<40&&min(p)<10*60);
  if(sad.length&&Math.random()<.3){const p=cp(sad),del=Math.random()<.25;
    post({h:pHandle(p),n:p.n,txt:cp(["Some people just don't see it… 🤐","Funny how loyalty works.","Just let me hoop. That's all I ask.","Ain't nobody gonna stop me but the bench 🪑"]),tag:del?"Deleted":"Player",likes:clout(2),rep:[{h:cp(RFAN),n:"",txt:"Is this about Coach?? 👀"},{h:`@${me.abbr}Nation`,n:"",txt:"Bro delete this"}]});
    if(del){p.rel=Math.max(0,(p.rel??60)-6);news(`📵 ${p.n} deleted a post calling out the coaching staff. Screenshots are everywhere.`);post({h:"@CBBInsider",n:"CBB Insider",v:true,txt:`${p.n} (${me.abbr}) posted, then deleted, a shot at his coaching staff. Locker room sources say it's "handled." 👀`,tag:"Drama",likes:clout(3)})}}
}

// ===================== 16 · RULE CHANGES BY ERA =====================
const RULES={
  sc24:{n:"Shot clock cut to 24 seconds",d:"Faster games, more possessions, higher scores."},
  three:{n:"Three-point line moved back a foot",d:"Threes get harder. Bigs and slashers matter more."},
  fom:{n:"Freedom of movement crackdown",d:"Refs call more fouls on the defense. More free throws."},
  lane:{n:"Lane widened to 16 feet",d:"Tougher to score in the paint."},
  portal:{n:"One free transfer a year",d:"You can sign one extra player from the portal each offseason."},
  chal:{n:"Coaches get a replay challenge",d:"One challenge per game. Fewer blown calls late."},
};
function rules(){if(!S.rules)S.rules={on:{},log:[],next:S.season+3+Math.floor(Math.random()*3)};return S.rules}
const ruleOn=k=>!!(S&&S.rules&&S.rules.on&&S.rules.on[k]);
const rulePts=()=>(ruleOn("sc24")?1.07:1)*(ruleOn("three")?.985:1)*(ruleOn("lane")?.99:1)*(ruleOn("fom")?1.02:1);
function ruleSeason(){
  const R=rules();if(S.season+1<R.next)return;const left=Object.keys(RULES).filter(k=>!R.on[k]);R.next=S.season+4+Math.floor(Math.random()*3);if(!left.length)return;
  const k=cp(left);R.on[k]=S.season+1;R.log.unshift({k,season:S.season+1});
  news(`📜 NEW RULE for ${seasonLabel(S.season+1)}: ${RULES[k].n}. ${RULES[k].d}`);
  post({h:"@CBBRulesCommittee",n:"Rules Committee",v:true,txt:`Starting next season: ${RULES[k].n}. ${RULES[k].d}`,tag:"Rules",likes:clout(2),rep:[{h:cp(RFAN),n:"",txt:cp(["They ruined the game 😤","FINALLY","Old heads are gonna hate this","This changes everything"])},{h:`@Coach${coachOf(T(rankIds()[0])).n.replace(/\W/g,"")}`,n:"",txt:"We'll adjust. Always do."}]});
}
function rulesHTML(){
  const R=S.rules;const L=R?R.log:[];
  return `<div class="panel" data-c="blue"><h3>📜 Rule book</h3>${L.length?`<div class="news">${L.map(x=>`<div><b>${seasonLabel(x.season)}:</b> ${esc(RULES[x.k].n)} <span class="sub">${esc(RULES[x.k].d)}</span></div>`).join("")}</div>`:'<p class="muted">The rules committee changes the sport every few seasons. Your system will have to keep up.</p>'}</div>`;
}

// ===================== 2nd list 4 · CELEBRITY SUPERFAN =====================
const CELEBS=[["Yung Bucket","rapper","🎤"],["Nova Reign","pop star","🎶"],["Brad Kingsley","movie star","🎬"],["Marcus 'Tank' Bell","NFL star","🏈"],["DJ Baseline","DJ","🎧"],["Ellie Vance","internet star","📱"],["Big Sal Moretti","late-night host","📺"],["Rico Diaz","boxing champ","🥊"],["Lana Sky","country singer","🤠"],["Chef Ramon","celebrity chef","🍳"]];
const celebBoost=()=>S&&S.celeb&&S.celeb.team===S.user?.015:0;
function celebRound(){
  if(S.mp||S.phase==="h2h")return;const C=S.celeb&&S.celeb.team===S.user?S.celeb:null,u=S.user,me=T(u),s=streakNow();
  if(!C){if((rankOf(u)<=15||s>=5)&&Math.random()<.07){const c=cp(CELEBS.filter(x=>!(S.celebPast||[]).includes(x[0])));if(!c)return;
      S.celeb={n:c[0],kind:c[1],i:c[2],team:u,since:S.season};news(`${c[2]} ${c[1][0].toUpperCase()+c[1].slice(1)} ${c[0]} is officially a ${me.name} fan and will sit courtside. Recruits noticed.`);
      post({h:"@"+c[0].replace(/\W/g,""),n:c[0],v:true,txt:`Officially a ${me.abbr} fan. Courtside next home game. Who's coming? 👀${c[2]}`,tag:"Celebrity",likes:clout(12),viral:true,rep:[{h:`@${me.abbr}Nation`,n:"",txt:"WELCOME TO THE FAMILY 😭"},{h:cp(RFAN),n:"",txt:"Bandwagon detected 🚨"}]})}
    return}
  if(s>=2&&Math.random()<.35)post({h:"@"+C.n.replace(/\W/g,""),n:C.n,v:true,txt:cp([`${me.abbr} DIFFERENT 🔥${C.i}`,`Told y'all. ${me.abbr} winning it all.`,`Courtside was CRAZY tonight ${C.i}`,`Coach ${coachNm()} for president`]),tag:"Celebrity",likes:clout(6)});
  if(s<=-3&&Math.random()<.3){const hot=rankIds().find(id=>id!==u);S.celebPast=(S.celebPast||[]).concat(C.n);S.celeb={...C,team:hot};
    news(`🚨 Bandwagon alert: ${C.n} has been spotted in a ${T(hot).name} hoodie.`);post({h:"@CBBInsider",n:"CBB Insider",v:true,txt:`${C.n} has switched teams. Now riding with ${T(hot).name}. ${me.abbr} fans are NOT happy 😭`,tag:"Celebrity",likes:clout(4)})}
}
const celebHome=W=>{const C=S&&S.celeb;return C&&C.team===S.user&&W.kind==="user"&&W.g.home===S.user?C:null};

// ===================== 2nd list 8 · PLAYBOOK BUILDER =====================
const PB_ACT={pnr:"Pick-and-roll",flare:"Flare screen",horns:"Horns",iso:"Isolation",post:"Post-up",floppy:"Floppy"};
const PB_SPOT={corner:["Corner three","three"],wing:["Wing three","three"],top:["Top-of-the-key three","three"],elbow:["Elbow jumper","mid"],paint:["At the rim","rim"]};
const PB_SYN={pnr:{rim:.008,mid:.006},flare:{three:.008},floppy:{three:.008,mid:.004},horns:{mid:.006,three:.004},post:{rim:.008},iso:{mid:.005,rim:.004}};
const pbook=()=>S.pbook||(S.pbook=[]);
// Called from the engine on some of your possessions.
function pbCall(g,o,lo){
  const B=S.pbook;if(!B||!B.length||o!==S.user||rnd()>=.08)return null;const ok=B.filter(p=>lo.some(x=>x.id===p.fin));if(!ok.length)return null;
  const P=ok[Math.floor(rnd()*ok.length)],pl=lo.find(x=>x.id===P.fin),type=PB_SPOT[P.spot][1],k=type==="three"?"thr":type==="mid"?"mid":"ins";
  const b=.008+clamp((g.A[pl.id][k]-72)*.0012,-.015,.02)+((PB_SYN[P.act]||{})[type]||0);
  if(g.txt)say(g,`${T(o).abbr} run "${P.name}".`);
  return {P,p:pl,type,b};
}
function pbRes(g,PC,made){g.pbk=g.pbk||{};const r=g.pbk[PC.P.id]||(g.pbk[PC.P.id]={r:0,m:0});r.r++;if(made)r.m++}
function pbAfter(res){
  if(!res||!res.pbk)return;for(const id in res.pbk){const P=pbook().find(x=>x.id===+id);if(!P)continue;P.r+=res.pbk[id].r;P.m+=res.pbk[id].m;
    if(!P.famous&&P.m>=60){P.famous=S.season;news(`📋 "${P.name}" is now the most talked-about play in college hoops. Opponents are scouting it.`);
      post({h:"@HoopsXsAndOs",n:"Xs and Os",v:true,txt:`Breaking down ${T(S.user).abbr}'s "${P.name}" set. ${PB_ACT[P.act]} into a ${PB_SPOT[P.spot][0].toLowerCase()} for ${(PL[P.fin]||{n:"their guy"}).n}. Unguardable lately. 🧠`,tag:"Film room",likes:clout(3)})}}
}
function pbookHTML(){
  if(isMP())return "";const B=pbook(),me=T(S.user),opts=(o,sel)=>Object.entries(o).map(([k,v])=>`<option value="${k}">${esc(Array.isArray(v)?v[0]:v)}</option>`).join("");
  return `<div class="panel" data-c="amber"><h3>📋 Your playbook</h3><p class="muted" style="font-size:13.5px">Design up to 4 plays. Your team calls them on some possessions when the finisher is on the floor. Plays that fit the player's skills work best, and a play with 60 makes gets famous.</p>
    ${B.length?`<div class="pb-list">${B.map(P=>{const pl=PL[P.fin];return `<div class="pb-p"><div><b>"${esc(P.name)}"</b>${P.famous?' <span class="tag amber">⭐ Famous</span>':""}<span class="sub">${esc(PB_ACT[P.act])} → ${esc(PB_SPOT[P.spot][0])} · ${pl?esc(pl.n):"(player left)"}</span></div><span class="num">${P.m}/${P.r} ${P.r?Math.round(P.m/P.r*100)+"%":""}</span><button class="linkbtn" data-act="pbDel" data-id="${P.id}">Remove</button></div>`}).join("")}</div>`:""}
    ${B.length<4?`<div class="pb-form"><input id="pbName" maxlength="18" placeholder="Name it (e.g. Thunder)" aria-label="Play name"><select id="pbAct" aria-label="Action">${opts(PB_ACT)}</select><select id="pbSpot" aria-label="Shot">${opts(PB_SPOT)}</select>
      <select id="pbFin" aria-label="Finisher">${me.roster.slice().sort((a,b)=>b.ovr-a.ovr).map(p=>`<option value="${p.id}">${esc(p.n)} (${p.pos} ${p.ovr})</option>`).join("")}</select><button class="btn" data-act="pbAdd">Add play</button></div>`:""}</div>`;
}
function pbAdd(){
  const v=id=>{const e=document.getElementById(id);return e?e.value:""},B=pbook();if(B.length>=4)return;
  const act=PB_ACT[v("pbAct")]?v("pbAct"):"pnr",spot=PB_SPOT[v("pbSpot")]?v("pbSpot"):"wing",fin=+v("pbFin")||T(S.user).roster[0].id;
  const name=(v("pbName").trim()||cp(["Thunder","Gold","Fist Up","Chicago","Zipper","Floppy Gold","Hammer","Spain"])).slice(0,18);
  B.push({id:(S.pbId=(S.pbId||0)+1),name,act,spot,fin,r:0,m:0});
}

// ===================== 2nd list 9 · ANALYTICS DEPARTMENT =====================
const anaOn=()=>!!(S&&S.ana&&S.ana.team===S.user&&!S.mp);
function anaHire(){if(isDem("old")||S.coach.pts<1||anaOn())return;S.coach.pts--;S.ana={team:S.user,since:S.season};news("🤓 You hired an analytics staff. Welcome to the spreadsheet era.")}
function advAfter(g){
  if(!g.pm||(g.home!==S.user&&g.away!==S.user))return;if(!S.adv||S.adv.season!==S.season)S.adv={season:S.season,p:{}};
  for(const p of T(S.user).roster){const b=g.box[p.id];if(!b||!b.min)continue;const a=S.adv.p[p.id]||(S.adv.p[p.id]={pm:0,g:0});a.pm+=g.pm[p.id]||0;a.g++}
}
function anaHTML(){
  if(isMP())return "";
  if(!anaOn())return `<div class="panel" data-c="blue"><h3>🤓 Analytics department</h3><p class="muted" style="font-size:13.5px">Hire a stats staff to unlock plus-minus, true shooting, usage, the four factors and a luck rating. They also find a small edge in every game.</p>
    <div class="row">${isDem("old")?'<span class="tag">Your Old School coach refuses to use "spreadsheet basketball."</span>':`<button class="btn ghost" data-act="anaHire" ${S.coach.pts<1?"disabled":""}>Hire them (1 skill point)</button>`}</div></div>`;
  const me=T(S.user),A=S.adv&&S.adv.season===S.season?S.adv.p:{},R=myResults(),close=R.filter(r=>Math.abs(r.hs-r.as)<=5),cw=close.filter(wonR).length,luck=(cw-(close.length-cw))/2;
  const tot=me.roster.reduce((s,p)=>{const x=p.s;s.fga+=x.fga||0;s.fgm+=x.fgm||0;s.tpm+=x.tpm||0;s.fta+=x.fta||0;s.to+=x.to||0;s.orb+=x.orb||0;s.pts+=x.pts||0;return s},{fga:0,fgm:0,tpm:0,fta:0,to:0,orb:0,pts:0}),gp=Math.max(1,R.length);
  const pc=v=>isFinite(v)?(v*100).toFixed(1)+"%":"–",rows=me.roster.filter(p=>p.s.g).sort((a,b)=>(b.s.min||0)-(a.s.min||0)).map(p=>{const x=p.s,a=A[p.id],use=(x.fga+.44*x.fta+x.to)/Math.max(1,tot.fga+.44*tot.fta+tot.to);
    return `<tr><td>${esc(p.n)}</td><td class="n ${a&&a.pm>0?"good":a&&a.pm<0?"bad":""}">${a&&a.g?(a.pm/a.g>0?"+":"")+(a.pm/a.g).toFixed(1):"–"}</td><td class="n">${pc(x.pts/(2*(x.fga+.44*x.fta)))}</td><td class="n">${pc((x.fgm+.5*x.tpm)/x.fga)}</td><td class="n">${pc(use)}</td><td class="n">${x.to?(x.ast/x.to).toFixed(1):"–"}</td></tr>`}).join("");
  return `<div class="panel" data-c="blue"><h3>🤓 Analytics department</h3>
    <div class="chips ana-chips"><div class="chip" data-c="blue"><span>eFG%</span><b>${pc((tot.fgm+.5*tot.tpm)/tot.fga)}</b></div><div class="chip" data-c="blue"><span>TO per game</span><b>${(tot.to/gp).toFixed(1)}</b></div><div class="chip" data-c="blue"><span>Off. reb per game</span><b>${(tot.orb/gp).toFixed(1)}</b></div><div class="chip" data-c="blue"><span>FT rate</span><b>${pc(tot.fta/tot.fga)}</b></div><div class="chip" data-c="${luck>0?"good":luck<0?"bad":""}"><span>Luck (close games)</span><b>${luck>0?"+":""}${luck} wins</b></div></div>
    <div class="tw"><table class="tbl"><thead><tr><th>Player</th><th class="n">+/- per game</th><th class="n">TS%</th><th class="n">eFG%</th><th class="n">Usage</th><th class="n">AST/TO</th></tr></thead><tbody>${rows||'<tr><td colspan="6" class="muted">No games yet.</td></tr>'}</tbody></table></div>
    <p class="muted" style="font-size:12.5px">Luck compares your record in games decided by 5 or fewer to a coin flip. Positive means you've been fortunate.</p></div>`;
}

// ===================== 25 · RETIREMENT AND EPILOGUE =====================
function retireHTML(){
  if(isMP())return "";
  return `<div class="panel" data-c="bad"><h3>🎓 Retire</h3><p class="muted" style="font-size:13.5px">Hang it up and watch the ending credits of your career: what happened to your players, your town, your rival and the coach who replaced you. You can un-retire from the ending screen.</p>
    <div class="row">${S.retAsk?`<button class="btn danger" data-act="retire">Yes, retire now</button><button class="btn ghost" data-act="retAsk" data-v="0">Not yet</button>`:'<button class="btn ghost" data-act="retAsk" data-v="1">Retire…</button>'}</div></div>`;
}
const FATES=[p=>`played ${2+hashN(p.n)%9} seasons in the NBA`,p=>`became a fan favorite overseas in ${cp(["Spain","Italy","Turkey","Greece","Australia","France"])}`,p=>`went into coaching and is now an assistant at his old high school`,p=>`opened a gym back home and trains kids for free`,p=>`became a TV analyst. He still won't shut up about your title run`,p=>`went to law school and now represents half the league's coaches`];
function epilogue(){
  const u=S.user,me=T(u),cur=record(u),H=(S.history||[]).filter(h=>h.team===u).concat(S.phase!=="offseason"&&cur.w+cur.l>0?[{w:cur.w,l:cur.l,seed:null,result:""}]:[]),w=H.reduce((s,h)=>s+h.w,0),l=H.reduce((s,h)=>s+h.l,0),titles=H.filter(h=>h.champ===u).length,ff=H.filter(h=>/Final Four|title game|Champion/i.test(h.result||"")).length,apps=H.filter(h=>h.seed).length;
  const legacy=Math.round(w*.5+titles*60+ff*20+apps*5),hof=titles>=1||w>=300||legacy>=250;
  const alum=(S.alumni||[]).slice().sort((a,b)=>b.ovr-a.ovr).slice(0,6).map(p=>({n:p.n,pos:p.pos,f:(p.draft&&p.draft.round===1?FATES[0]:FATES[1+hashN(p.n)%5])(p)}));
  const X=S.town&&S.town.team===u?S.town:null;
  const rv=Object.entries(S.rivals||{}).sort((a,b)=>(b[1].w+b[1].l)-(a[1].w+a[1].l))[0];
  const succ=`${genName()}`,so=ovr(me);
  return {season:S.season,w,l,titles,ff,apps,legacy,hof,alum,town:X?X.items.map(i=>i.t):[],rival:rv?{n:rv[0],w:rv[1].w,l:rv[1].l,team:rv[1].team}:null,succ,succRec:so>=80?"went 24-9 in his first season and kept the machine rolling":so>=72?"went 17-15 and spent the year hearing your name everywhere he went":"went 11-20 and the fans started a chant for you to come back",seasons:H.length};
}
function renderEpilogue(){
  const E=S.coachEnd,me=T(S.user),names=[...E.alum.map(a=>a.n),...me.roster.map(p=>p.n)].slice(0,18);
  app.innerHTML=`<div class="epi" style="--c1:${me.c1};--c2:${me.c2}">
    <div class="epi-top"><span class="eyebrow">The end of an era · ${seasonLabel(E.season)}</span><h1>Coach ${esc(coachNm())} retires</h1><p class="num">${E.seasons} season${E.seasons===1?"":"s"} · ${E.w}-${E.l} · ${E.titles} national title${E.titles===1?"":"s"} · ${E.ff} Final Four${E.ff===1?"":"s"} · ${E.apps} NCAA bids</p></div>
    <div class="panel" data-c="amber"><h3>Legacy</h3><p>Legacy score <b class="num">${E.legacy}</b>. ${E.hof?`Inducted into the Hall of Fame in ${E.season+5}. The speech ends with: "I never made a shot in my life. They did. Every one of them."`:`Not a Hall of Famer, but every former player showed up to the retirement party. That counts for something.`}</p></div>
    ${E.alum.length?`<div class="panel"><h3>Where are they now?</h3><div class="news">${E.alum.map(a=>`<div><b>${esc(a.n)}</b> (${a.pos}) ${esc(a.f)}.</div>`).join("")}</div></div>`:""}
    <div class="panel"><h3>The town</h3><p>${E.town.length?esc(E.town.slice(-3).join(" ")):`${esc(me.name)}'s town moved on quietly.`} ${E.titles?"Your parking spot is painted gold forever.":""}</p></div>
    ${E.rival?`<div class="panel"><h3>The rival</h3><p>${esc(E.rival.n)}${E.rival.team!=null?` of ${esc(T(E.rival.team).name)}`:""} went ${E.rival.w}-${E.rival.l} against you. He sent a handwritten note: "You made me better. Don't tell anybody I said that."</p></div>`:""}
    <div class="panel"><h3>The successor</h3><p>${esc(me.name)} hired ${esc(E.succ)}. He ${esc(E.succRec)}.</p></div>
    <div class="credits" aria-hidden="true"><div class="cr-roll"><b>CBB DYNASTY</b><span>Head coach</span><i>Coach ${esc(coachNm())}</i><span>Starring</span>${names.map(n=>`<i>${esc(n)}</i>`).join("")}<span>And the students of</span><i>${esc(me.name)}</i><b>THE END</b></div></div>
    <div class="row" style="justify-content:center"><button class="btn" data-act="menu">Back to the main menu</button><button class="btn ghost" data-act="unretire">Un-retire and keep coaching</button></div></div>`;
}

// ===================== Season-end and per-round hooks =====================
function seasonEnd18(){
  if(S.mp)return;const u=S.user,rec=record(u),N=S.ncaa,tw=ncaaWins(u),champ=N&&N.champ===u;
  try{townSeason(rec,tw,champ)}catch(e){}
  try{makeFilm(rec,tw,champ)}catch(e){}
  try{famRecord(S.off&&S.off.departed);famInject()}catch(e){}
  try{ruleSeason()}catch(e){}
}
function round18(){if(!S||S.phase==="h2h"||S.mp)return;try{townRound()}catch(e){}try{celebRound()}catch(e){}try{socialAfter()}catch(e){}}

// ===================== FRAME 9 · TEAM COLOR THEME =====================
function lum(hex){const m=/^#?([0-9a-f]{6})$/i.exec(hex||"");if(!m)return .3;const n=parseInt(m[1],16),c=[n>>16&255,n>>8&255,n&255].map(v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)});return .2126*c[0]+.7152*c[1]+.0722*c[2]}
const themeOn=()=>{try{return localStorage.getItem("cbb-tt")!=="off"}catch(e){return true}};
function teamTheme(){
  const b=document.body;if(!b||!b.style)return;const on=S&&themeOn()&&S.user!=null&&S.phase!=="h2h";
  if(!on){b.style.removeProperty("--ta");b.style.removeProperty("--ta-ink");if(b.classList)b.classList.remove("tt");return}
  const t=T(S.user),ok=c=>{const L=lum(c);return L>.06&&L<.8};const a=ok(t.c1)?t.c1:ok(t.c2)?t.c2:`color-mix(in srgb,${t.c1} 50%,#ffffff)`;
  const L=/^#/.test(a)?lum(a):.35;b.style.setProperty("--ta",a);b.style.setProperty("--ta-ink",L>.36?"#0d0f14":"#ffffff");if(b.classList)b.classList.add("tt");
}

// ===================== FRAME 13 · NOTIFICATION BADGES =====================
function badgeTokens(){
  if(!S||isMP())return {};const B={},R=S.phase==="regular";
  try{if(R&&debateCard())B.feed="db-"+S.debate.k}catch(e){}
  try{if(dwin())B.roster="dw-"+S.season}catch(e){}
  try{if(!(S.naming&&S.naming.team===S.user&&S.naming.years>0)&&S.phase!=="offseason")B.arena="nm-"+S.season}catch(e){}
  try{if(R&&S.apWeek&&!(S.ballot&&S.ballot.season===S.season&&S.ballot.week===(S.apWeek||1)&&S.ballot.sent))B.top25="bal-"+S.season+"-"+S.apWeek}catch(e){}
  try{if(canEditSched()&&hhOffers().some(o=>!o.done))B.schedule="hh-"+S.season}catch(e){}
  if(S.town&&S.town.items&&S.town.items.length)B.town="tw-"+S.town.items.length;
  if(S.films&&S.films.length)B.films="fm-"+S.films.length;
  if(S.coach.pts>0)B.coach="pt-"+S.coach.pts;
  return B;
}
function hasDot(k,B){B=B||badgeTokens();return !!B[k]&&(S.seenB||{})[k]!==B[k]}
const dotHTML=on=>on?'<span class="ndot" aria-label="New"></span>':"";
function markSeen(k){const B=badgeTokens();if(B[k]){S.seenB=S.seenB||{};S.seenB[k]=B[k]}}

// ===================== FRAME 1 · BOTTOM TAB BAR (phones) =====================
function botbarHTML(tabs){
  const B=badgeTokens(),has=k=>tabs.some(([x])=>x===k),un=feedUnread(),main=["home","roster","schedule","feed"].filter(has);
  const items=[["home","🏠","Home"],["roster","👥","Team"],["schedule","📅","Schedule"],["feed","💬","Courtside"]].filter(x=>main.includes(x[0]));
  const moreDot=tabs.some(([k])=>!main.includes(k)&&hasDot(k,B));
  return `<nav class="botbar" aria-label="Main">${items.map(([k,i,l])=>`<button class="bb ${S.tab===k&&!S.moreOpen?"on":""}" data-act="tab" data-t="${k}"><span class="bi">${i}${k==="feed"&&un&&S.tab!=="feed"?`<span class="nbadge">${Math.min(99,un)}</span>`:dotHTML(hasDot(k,B))}</span>${l}</button>`).join("")}
    <button class="bb ${S.moreOpen||!main.includes(S.tab)?"on":""}" data-act="moreT"><span class="bi">☰${dotHTML(moreDot)}</span>More</button></nav>
    ${S.moreOpen?`<div class="moresheet" role="dialog" aria-label="All sections"><div class="ms-in"><div class="row" style="justify-content:space-between"><b>All sections</b><button class="linkbtn" data-act="moreT">Close</button></div>
      <div class="ms-grid">${tabs.map(([k,l])=>`<button class="ms-i ${S.tab===k?"on":""}" data-act="tab" data-t="${k}"><span>${TAB_ICON[k]||"•"}${dotHTML(hasDot(k,B))}</span>${esc(l)}</button>`).join("")}</div></div></div>`:""}
    <div class="bb-space"></div>`;
}

// ===================== FRAME 3 · ONE BIG NEXT BUTTON =====================
const FAB_ORDER=[["wDone","Continue"],["lockSched","Lock in schedule"],["magDone","Start the season"],["sim","Sim next game"],["simRound","Sim next round"],["startNcaa","Start the tournament"],["offseason","Go to the offseason"],["selNext","Next reveal"],["offStep",null],["finishSigning","Finish signing day"]];
function fabFind(){
  if(!S||!app.querySelector||S.moreOpen)return null;
  for(const [a,l] of FAB_ORDER){const el=app.querySelector(`button[data-act="${a}"]:not([disabled])`);if(el)return {el,a,l:l||el.textContent.trim().replace(/\s+/g," ").slice(0,30)}}
  // On any other hub tab, the Next button takes you home, where the next step lives.
  if(S.tab!=="home"&&!WATCH&&S.phase!=="offseason"&&!S.pv&&S.ybView==null&&app.querySelector(".navgroups")){const el=app.querySelector('button[data-act="tab"][data-t="home"]');if(el)return {el,a:"tab",l:"Back to the next step"}}
  return null;
}
function fabUpdate(){
  const f=document.getElementById("fab");if(!f||!("hidden" in f))return;const F=WATCH&&!WATCH.g.over?null:fabFind();
  if(!F){f.hidden=true;return}
  // Only float it when the real button is off screen.
  try{const r=F.el.getBoundingClientRect();if(r.height&&r.top<innerHeight-90&&r.bottom>40){f.hidden=true;return}}catch(e){}
  if(!fabUpdate.on&&typeof addEventListener==="function"){fabUpdate.on=1;let q=0;addEventListener("scroll",()=>{if(!q){q=1;requestAnimationFrame(()=>{q=0;try{fabUpdate()}catch(e){}})}},{passive:true})}
  f.hidden=false;f.textContent="";const s=document.createElement("span");s.textContent="▶ "+F.l;if(f.appendChild)f.appendChild(s);else f.textContent="▶ "+F.l;
  f.onclick=()=>{const G=fabFind();if(G)G.el.click()};
}

// ===================== FRAME 5 · DASHBOARD HOME GRID =====================
function dashHTML(){
  if(isMP())return "";const u=S.user,me=T(u),R=myResults(),L=R[R.length-1],tile=(t,k,h,body,dot)=>`<button class="dt" data-act="tab" data-t="${t}"><span class="dt-h">${k} ${h}${dotHTML(dot)}</span>${body}</button>`;
  const conf=S.teams.filter(t=>t.conf===me.conf).map(t=>({t,r:confRec(t.id)})).sort((a,b)=>(b.r.w-b.r.l)-(a.r.w-a.r.l)||netOf(a.t.id)-netOf(b.t.id));
  const myI=conf.findIndex(x=>x.t.id===u),show=conf.slice(0,3);if(myI>2)show.push(conf[myI]);
  const top=me.roster.filter(p=>p.s.g).sort((a,b)=>(b.s.pts/b.s.g)-(a.s.pts/a.s.g))[0],F=(S.feed||[])[0],B=badgeTokens(),X=S.town&&S.town.team===u?S.town:null;
  const ap=rankIds().slice(0,5);
  return `<div class="dash">
    ${tile("schedule","🏀","Last game",L?`<b class="dt-big ${wonR(L)?"good":"bad"}">${wonR(L)?"W":"L"} ${scoreStr(L)}</b><span class="dt-s">${L.h===u?"vs":"at"} ${esc(T(oppOf(L)).name)}</span>`:`<span class="dt-s">No games yet</span>`)}
    ${tile("standings","📊",esc(CONFS[me.conf]),`<span class="dt-list">${show.map(x=>`<span class="${x.t.id===u?"me":""}">${conf.indexOf(x)+1}. ${esc(x.t.abbr)} ${x.r.w}-${x.r.l}</span>`).join("")}</span>`)}
    ${tile("roster","⭐","Top performer",top?`<b class="dt-big">${(top.s.pts/top.s.g).toFixed(1)} ppg</b><span class="dt-s">${esc(top.n)}</span>`:`<span class="dt-s">${esc(me.roster.slice().sort((a,b)=>b.ovr-a.ovr)[0].n)} (best OVR)</span>`,hasDot("roster",B))}
    ${tile("feed","💬","Courtside",F?`<span class="dt-s dt-clip"><b>${esc(F.n||F.h)}</b> ${esc(F.txt)}</span>`:`<span class="dt-s">Quiet so far</span>`,hasDot("feed",B))}
    ${tile("top25","🏅","Top 25",`<span class="dt-list">${ap.map((id,i)=>`<span class="${id===u?"me":""}">${i+1}. ${esc(T(id).abbr)}</span>`).join("")}${rankOf(u)>5?`<span class="me">${rankOf(u)<=25?rankOf(u)+". ":"NR "}${esc(me.abbr)}</span>`:""}</span>`,hasDot("top25",B))}
    ${tile("town","🏙️","Job & town",`<b class="dt-big">${esc(secLabel(S.job.sec))}</b><span class="dt-s">Job security ${Math.round(S.job.sec)} · Town level ${townLvl()}/6${S.celeb&&S.celeb.team===u?` · ${S.celeb.i} ${esc(S.celeb.n)} courtside`:""}</span>`,hasDot("town",B))}
  </div>`;
}

const ACT18={
  film(d){S.filmView=d.i===""||d.i==null?null:+d.i;scrollTo(0,0)},
  pbAdd(){pbAdd()},pbDel(d){S.pbook=pbook().filter(p=>p.id!==+d.id)},
  anaHire(){anaHire()},
  retAsk(d){S.retAsk=d.v==="1"},retire(){S.retAsk=false;S.coachEnd=epilogue();scrollTo(0,0)},unretire(){S.coachEnd=null;S.tab="home";scrollTo(0,0)},
  moreT(){S.moreOpen=!S.moreOpen},
  theme(){try{localStorage.setItem("cbb-tt",themeOn()?"off":"on")}catch(e){}},
};
function patchACT18(){
  Object.assign(ACT,ACT18);const tab0=ACT.tab;
  ACT.tab=d=>{S.moreOpen=false;if(d.t!=="films")S.filmView=null;tab0(d);markSeen(d.t)};
}

// ===================== MY PLAYER: one player, high school to the NBA draft =====================
// The dynasty runs as normal with the AI coaching your school. S.mp marks the save, and your player carries p.mp.
const MPC={name:"",pos:"SG",ar:0,ht:76,st:4,step:"create",offers:null};
const MP_FOCUS={shoot:["Shooting",["thr","mid"]],finish:["Finishing",["ins","ath"]],play:["Playmaking",["pas","hnd"]],def:["Defense",["pdef","idef"]],glass:["Rebounding",["reb","idef"]]};
const NBA=["Atlanta","Boston","Brooklyn","Charlotte","Chicago","Cleveland","Dallas","Denver","Detroit","Golden State","Houston","Indiana","LA Clippers","LA Lakers","Memphis","Miami","Milwaukee","Minnesota","New Orleans","New York","Oklahoma City","Orlando","Philadelphia","Phoenix","Portland","Sacramento","San Antonio","Toronto","Utah","Washington"];
const isMP=()=>!!(S&&S.mp);
const mpP=()=>S&&S.mp?PL[S.mp.pid]||null:null;
const MP_HIDE=new Set(["nil","practice","locker","plan","uniforms","coach","trophies","staff","tools"]);

// Where a player with this rating would fit on a roster: 0 = starter.
function roleAt(t,pos,ovr,skip){return t.roster.filter(p=>p.pos===pos&&p!==skip&&p.yr<=LASTYR()&&p.ovr>ovr+2).length}
// The coach's trust: good games move you up the depth chart, like a couple of rating points.
const mpTrust=()=>S&&S.mp?S.mp.tr??2:0;
const ROLE=["Starter from day one","Sixth man","Rotation minutes","End of the bench"];
function mpOffers(st,ovr,pos,exclude){
  const want=st>=5?[3.6,5]:st===4?[2.6,4.4]:[1.4,3.2];
  const pool=S0teams().filter(t=>t.pres>=want[0]&&t.pres<=want[1]&&t.id!==exclude);
  // A mix: a few places you'd play right away, a few where you'd have to earn it.
  const all=pool.map(t=>({tid:t.id,role:Math.min(3,roleAt(t,pos,ovr)),r:Math.random()})).sort((a,b)=>a.r-b.r);
  const play=all.filter(o=>o.role<=1).slice(0,3),rest=all.filter(o=>!play.includes(o)).slice(0,6-play.length);
  return play.concat(rest).map(({tid,role})=>({tid,role})).sort((a,b)=>T0(b.tid).pres-T0(a.tid).pres);
}
// Offers come from the league you'll actually play in: it's built here and kept until you commit.
let MPS=null;
function mpLeague(){if(!MPS){newDynasty(0);MPS=S;S=null}return MPS}
function S0teams(){return S.teams}
const T0=id=>T(id);

function renderMPCreate(){
  const C=MPC,[lo,hi]=HT[C.pos];C.ht=clamp(C.ht,lo,hi);if(!ARCH[C.pos][C.ar])C.ar=0;
  const chips=(act,list,cur)=>list.map(([v,l])=>`<button class="uchip ${String(cur)===String(v)?"on":""}" data-act="${act}" data-k="${v}" aria-pressed="${String(cur)===String(v)}">${esc(l)}</button>`).join("");
  let body="";
  if(C.step==="create"){
    body=`<div class="panel" data-c="amber"><h3>Create your player</h3>
      <div class="row"><label for="mpName" class="sub">Name</label><input id="mpName" class="nm" maxlength="24" placeholder="First Last" value="${esc(C.name)}" style="width:min(100%,280px)"></div>
      <h3>Position</h3><div class="row">${chips("mpPos",POS.map(p=>[p,POS_NAME[p]]),C.pos)}</div>
      <h3>Play style</h3><div class="schemes">${ARCH[C.pos].map(([n,b],i)=>`<button class="scheme ${C.ar===i?"on":""}" data-act="mpAr" data-k="${i}" aria-pressed="${C.ar===i}"><b>${esc(n)}</b><small>${Object.entries(b).filter(([,v])=>v>0).map(([k])=>ATTR_NAME[k]).join(", ")}</small></button>`).join("")}</div>
      <h3>Height</h3><div class="row">${chips("mpHt",[...Array(hi-lo+1)].map((_,i)=>[lo+i,htStr(lo+i)]),C.ht)}</div>
      <h3>Recruiting ranking</h3><div class="row">${chips("mpSt",[[3,"★★★ Under the radar"],[4,"★★★★ Top 100"],[5,"★★★★★ Blue-chipper"]],C.st)}</div>
      <p class="muted" style="font-size:13px">A five-star starts better and gets offers from blue bloods, but has to fight for minutes. A three-star can start right away somewhere smaller and grow into a star.</p>
      <div class="row"><button class="btn big" data-act="mpSeeOffers">See my scholarship offers →</button></div></div>`;
  } else {
    const rt=STAR_BASE[C.st]+4;S=mpLeague();
    body=`<div class="panel" data-c="blue"><div class="row" style="justify-content:space-between"><h3>Scholarship offers</h3><button class="small-btn" data-act="mpBack">← Edit player</button></div>
      <p class="sub">${esc(C.name||"Your player")} · ${htStr(C.ht)} ${esc(ARCH[C.pos][C.ar][0])} · ${"★".repeat(C.st)} · about ${rt} OVR. Pick a school. Your minutes depend on who's ahead of you.</p>
      <div class="teams">${C.offers.map(o=>{const t=T0(o.tid);return `<button class="team-card" data-act="mpCommit" data-id="${t.id}" style="--tc:${t.c1}">
        <span class="logo" style="--b1:${t.c1};--b2:${t.c2}">${esc(t.abbr)}</span>
        <span style="min-width:0"><span class="name">${esc(t.name)}</span><br><span class="sub">${esc(CONFS[t.conf])} · <span class="stars">${starStr(Math.round(clamp(t.pres,1,5)))}</span></span><br><span class="tag ${o.role===0?"good":o.role>=3?"bad":""}">${ROLE[o.role]}</span></span>
        <span class="ovr"><small>OVR</small>${ovr(t)}</span></button>`}).join("")}</div></div>`;
    S=null;
  }
  app.innerHTML=`${heroHTML(true)}<div class="row" style="justify-content:space-between"><button class="btn ghost" data-act="titleMode" data-m="menu">← Home</button><span class="eyebrow">My Player · Career mode</span></div>${slotsHTML()}${body}`;
}

function mpStart(tid){
  const C=MPC,name=C.name.trim()||`${genName()}`;
  S=mpLeague();MPS=null;S.user=tid;S.firstTeam=tid;S.slot=pickSlot||1;startSeason(2027);const me=T(tid);
  let idx=-1,lo=999;me.roster.forEach((p,i)=>{if(p.pos===C.pos&&p.ovr<lo&&!p.star){lo=p.ovr;idx=i}});if(idx<0)idx=me.roster.length-1;
  const np=newPlayer(C.pos,STAR_BASE[C.st]+4,0,C.st,C.ar,me);np.n=name;np.ht=C.ht;giveArch(np,C.ar);np.mp=true;np.no=C.pos==="C"?pick([0,4,21,32,50]):pick([1,2,3,5,11,23]);
  me.roster[idx]=np;buildPL();RK.key=null;
  S.mp={pid:np.id,name,start:S.season,focus:"shoot",xp:0,schools:[tid],log:[],done:null};
  me.plan=aiPlan(me);S.job.sec=100;S.news=[];S.tab="mp";
  news(`${name} signed with ${me.name}. Time to earn some minutes.`);
  post({h:`@${name.replace(/\W/g,"")}${np.no}`,n:name,txt:`Committed!! 💍 Let's work. #${me.abbr}`,tag:"Recruiting"});
  MPC.step="create";MPC.offers=null;TITLE.mode="menu";
}

function mpRole(){const p=mpP();if(!p)return 3;const t=T(S.user),d=depthOf(t,p.pos).indexOf(p);return d<0?3:Math.min(3,d===0?0:d===1?(p.s.min/60/Math.max(1,p.s.g)>=18?1:2):3)}
function mpGoals(){
  const p=mpP();if(!p)return [];const G=S.mp.goals;if(G&&G.season===S.season)return G.list;
  const t=T(S.user),r=depthOf(t,p.pos).indexOf(p),start=r===0;
  const list=[{k:"ppg",t:start?Math.max(8,Math.round((p.ovr-58)*.6)):4,l:"points per game"},{k:"mpg",t:start?26:12,l:"minutes per game"},
    t.pres>=3.2?{k:"ncaa",l:"Make the NCAA Tournament"}:{k:"500",l:"Finish with a winning record"}];
  if(p.ovr>=79)list.push({k:"allc",l:"Make an All-Conference team"});
  S.mp.goals={season:S.season,list};return list;
}
function goalState(g){
  const p=mpP();if(!p)return [0,false];const gp=Math.max(1,p.s.g);
  if(g.k==="ppg"){const v=p.s.pts/gp;return [v,v>=g.t]}
  if(g.k==="mpg"){const v=p.s.min/60/gp;return [v,v>=g.t]}
  if(g.k==="ncaa")return [null,!!(S.ncaa&&S.ncaa.seed[S.user]!=null)];
  if(g.k==="500"){const r=record(S.user);return [null,r.w>r.l]}
  if(g.k==="allc")return [null,(p.aw||[]).some(a=>a.startsWith(String(S.season))&&/All-/.test(a))];
  return [null,false];
}
function mpProj(p){const sc=p.ovr+(3-Math.min(3,p.yr))*1.5;const k=Math.round((90-sc)*4)+1;return k<1?1:k}
const projTxt=k=>k<=5?"Top-5 pick":k<=14?"Lottery pick":k<=30?"First round":k<=60?"Second round":"Undrafted";

function mpAfter(gm){
  if(!isMP())return;const p=mpP(),L=S.lastGame;if(!p||(gm.h!==S.user&&gm.a!==S.user)||!L)return;const b=L.box[p.id];
  const won=gm.winner===S.user,o=T(gm.h===S.user?gm.a:gm.h);
  if(!b||b.min<30){S.mp.log.unshift(`DNP vs ${o.abbr}`);news(`${p.n} didn't get in the game against ${o.name}.`)}
  else{S.mp.xp+=b.min/60+gameScore(b)*.5;const gs=gameScore(b);S.mp.tr=clamp(mpTrust()+(gs>=10?.35:gs>=5?.1:b.min>600&&gs<2?-.25:0),0,6);const ln=`${boxLine(b)} in ${Math.round(b.min/60)} min`;S.mp.log.unshift(`${won?"W":"L"} vs ${o.abbr}: ${ln}`);
    if(b.pts>=(S.mp.hi||0)){S.mp.hi=b.pts}
    if(gameScore(b)>=14||b.pts>=20)post({h:`@${p.n.replace(/\W/g,"")}${p.no}`,n:p.n,txt:pick(["Locked in 🔒","Just hoopin 🏀","Team W. Always. 💯","They gon learn 😤"]),tag:"You"});}
  S.mp.log.length=Math.min(S.mp.log.length,12);
}
function mpCard(){
  const p=mpP();if(!p)return "";const s=p.s,gp=Math.max(1,s.g),r=mpRole();
  return `<div class="panel mpc" data-c="amber" style="--c1:${T(S.user).c1}"><div class="row" style="justify-content:space-between"><h3>${esc(p.n)} · #${p.no}</h3><span class="tag amber">${p.ovr} OVR · ${YRS[Math.min(3,p.yr)]}</span></div>
    <div class="statgrid"><div><span class="big">${f1(s.pts/gp)}</span><span>PPG</span></div><div><span class="big">${f1((s.orb+s.drb)/gp)}</span><span>RPG</span></div><div><span class="big">${f1(s.ast/gp)}</span><span>APG</span></div><div><span class="big">${f1(s.min/60/gp)}</span><span>MPG</span></div></div>
    <p class="sub">${esc(["Starter","Sixth man","Rotation player","Bench"][r])} · Draft stock: ${projTxt(mpProj(p))}${S.mp.log[0]?` · Last game: ${esc(S.mp.log[0])}`:""}</p>
    <div class="row"><button class="small-btn" data-act="tab" data-t="mp">Open My Player</button></div></div>`;
}
function tabMP(){
  const p=mpP();if(!p)return '<p class="muted">Your player is gone.</p>';const t=T(S.user),G=mpGoals(),F=S.mp.focus;
  return `<div class="phead" style="background:linear-gradient(135deg,${t.c1},color-mix(in srgb,${t.c1} 40%,#000))"><span class="pno">#${p.no}</span>
    <div><div class="eyebrow" style="color:#ffd34d">${esc(t.name)} · ${POS_NAME[p.pos]} · ${YRS[Math.min(3,p.yr)]}</div><h1 style="font-size:clamp(28px,7vw,48px)">${esc(p.n)}</h1>
    <div class="num" style="font-size:16px">${htStr(p.ht)} · ${p.ovr} OVR · ${esc(archName(p))} · NBA draft: ${projTxt(mpProj(p))}</div></div></div>
  ${mpCard()}
  <div class="grid2"><div class="panel" data-c="good"><h3>Season goals</h3><p class="muted" style="font-size:13px">Every goal you hit adds growth this summer.</p>
    ${G.map(g=>{const [v,ok]=goalState(g);return `<div class="row" style="justify-content:space-between;flex-wrap:nowrap"><span>${ok?"✅":"⬜"} ${g.t!=null?`${g.t}+ ${esc(g.l)}`:esc(g.l)}</span>${v!=null?`<b class="num">${f1(v)}</b>`:""}</div>`}).join("")}</div>
  <div class="panel" data-c="blue"><h3>Training focus</h3><p class="muted" style="font-size:13px">What you work on between games. It grows those skills in the offseason.</p>
    <div class="schemes">${Object.entries(MP_FOCUS).map(([k,[n,ks]])=>`<button class="scheme ${F===k?"on":""}" data-act="mpFocus" data-k="${k}" aria-pressed="${F===k}"><b>${esc(n)}</b><small>${ks.map(x=>ATTR_NAME[x]).join(", ")}</small></button>`).join("")}</div></div></div>
  <div class="panel"><h3>Skills</h3><div class="attrs">${SK.map(k=>{const v=attrVal(p,k);return `<div class="attr"><span>${ATTR_NAME[k]}${MP_FOCUS[F][1].includes(k)?" ⬆":""}</span><b class="num" style="text-align:right">${v}</b><div class="bar"><i style="width:${clamp((v-35)/64*100,0,100)}%"></i></div></div>`}).join("")}</div></div>
  <div class="grid2"><div class="panel"><h3>Game log</h3>${S.mp.log.length?`<div class="news">${S.mp.log.map(x=>`<div>${esc(x)}</div>`).join("")}</div>`:'<p class="muted">No games yet.</p>'}</div>
  <div class="panel" data-c="amber"><h3>Honors</h3>${(p.aw||[]).length?`<div class="news">${p.aw.slice().reverse().map(x=>`<div>${esc(x)}</div>`).join("")}</div>`:'<p class="muted">None yet. Go get some.</p>'}<div class="row"><button class="small-btn" data-act="player" data-id="${p.id}">Full player page</button></div></div></div>`;
}

// Offseason. beginOffseason leaves your player alone (no graduation, no portal), then this screen decides.
function mpPreOff(){
  if(!isMP())return;const p=mpP();if(!p)return;S.job.sec=100;
  const hit=mpGoals().filter(g=>goalState(g)[1]).length;S.mp.lastGoals={hit,of:mpGoals().length};S.mp.before=p.ovr;
  S.mp.bonus=hit*.6+Math.min(1.5,S.mp.xp/400);S.mp.xp=0;
  const ks=MP_FOCUS[S.mp.focus][1];for(const k of ks)p.at[k]=(p.at[k]||0)+1+(hit>=2?1:0);
}
const mpGrowth=p=>p.mp&&S.mp?S.mp.bonus||0:0;
function mpOffStep(){
  const p=mpP(),O=S.off;if(!p)return "";const done=p.yr>=4,k=mpProj(p),h=S.history[S.history.length-1],LG=S.mp.lastGoals||{hit:0,of:0};
  const yrAw=(p.aw||[]).filter(a=>a.startsWith(String(S.season)));
  const opts=O.mpt?`<div class="panel" data-c="blue"><div class="row" style="justify-content:space-between"><h3>Transfer offers</h3><button class="small-btn" data-act="mpTBack">← Back</button></div><div class="teams">${O.mpt.map(o=>{const t=T(o.tid);return `<button class="team-card" data-act="mpTransfer" data-id="${t.id}" style="--tc:${t.c1}"><span class="logo" style="--b1:${t.c1};--b2:${t.c2}">${esc(t.abbr)}</span><span style="min-width:0"><span class="name">${esc(t.name)}</span><br><span class="sub">${esc(CONFS[t.conf])}</span><br><span class="tag ${o.role===0?"good":o.role>=3?"bad":""}">${ROLE[o.role]}</span></span><span class="ovr"><small>OVR</small>${ovr(t)}</span></button>`}).join("")}</div></div>`
    :`<div class="panel" data-c="amber"><h3>What's next?</h3><p>NBA scouts have you as: <b>${projTxt(k)}</b>${k<=60?` (around pick ${k})`:""}.</p>
      <div class="row">${done?"":`<button class="btn big" data-act="mpReturn">Come back for my ${YRS[p.yr]} year</button>`}<button class="btn ${done?"big":"ghost"}" data-act="mpDeclare">${done?"Enter the NBA draft":"Declare for the NBA draft"}</button>${done?"":`<button class="btn ghost" data-act="mpTOffers">Enter the transfer portal</button>`}</div>
      ${done?'<p class="muted" style="font-size:13px">Your college eligibility is up. Time to find out where you land.</p>':'<p class="muted" style="font-size:13px">Declaring ends your college career. Transferring moves you to a new school next season.</p>'}</div>`;
  return `<div class="grid2"><div class="panel" data-c="good"><h3>Your season</h3><p class="num" style="font-size:40px;font-weight:700;line-height:1">${S.mp.before} → ${p.ovr} OVR</p>
      <p>${esc(T(S.user).name)} went ${h.w}-${h.l}. ${esc(h.result)}.</p><p>You hit ${LG.hit} of ${LG.of} goals${LG.hit?", and it showed in the gym this summer":""}.</p>
      ${yrAw.length?`<div class="news">${yrAw.map(a=>`<div>🏅 ${esc(a.slice(5))}</div>`).join("")}</div>`:""}</div>
    <div class="panel"><h3>Career so far</h3>${mpCareerTable(p)}</div></div>${opts}`;
}
function mpCareerTable(p){
  const rows=(p.car||[]).map(r=>({y:r.y,t:r.t,s:Object.fromEntries(STATK.map((k,i)=>[k,r.s[i]]))}));
  if(S.phase!=="offseason"&&p.s.g)rows.push({y:S.season,t:S.user,s:p.s});
  return rows.length?`<div class="tw"><table class="tbl"><thead><tr><th>Season</th><th>Team</th><th class="n">G</th><th class="n">Min</th><th class="n">Pts</th><th class="n">Reb</th><th class="n">Ast</th></tr></thead><tbody>${rows.map(r=>{const g=Math.max(1,r.s.g);return `<tr><td class="num">${seasonLabel(r.y)}</td><td>${badge(T(r.t))}</td><td class="n">${r.s.g}</td><td class="n">${f1(r.s.min/60/g)}</td><td class="n"><b>${f1(r.s.pts/g)}</b></td><td class="n">${f1((r.s.orb+r.s.drb)/g)}</td><td class="n">${f1(r.s.ast/g)}</td></tr>`}).join("")}</tbody></table></div>`:'<p class="muted">No games yet.</p>';
}
// The AI finishes your school's offseason: draft decisions, recruiting, then the new season.
function mpAutoOff(){
  const O=S.off;if(!O)return;if((O.tw||[]).length)twResolve();O.invite=null;
  O.board.forEach((slot,si)=>{const order=slot.cands.map((c,ci)=>[c,ci]).sort((a,b)=>b[0].st-a[0].st);for(const [c,ci] of order){if(slot.signed)break;if(c.status==="open"&&c.cost<=O.points)offer(si,ci)}});
  finishSigning();const me=T(S.user);me.plan=aiPlan(me);S.job.sec=100;S.tab="mp";
}
function mpRemove(p,why){const t=T(S.user),i=t.roster.indexOf(p);if(i>=0)t.roster[i]=newPlayer(p.pos,recruitOvr(3,t),0,3,null,t);
  S.alumni.push({id:p.id,eid:p.eid,n:p.n,pos:p.pos,no:p.no,ht:p.ht,st:p.st,ovr:p.ovr,car:p.car||[],aw:p.aw||[],left:why,draft:p.draft||null,until:S.season});buildPL()}
function mpDeclare(){
  const p=mpP();if(!p)return;const k=mpProj(p)+Math.round(normal()*4),pk=clamp(k,1,99),ok=pk<=60;
  if(ok)p.draft={y:S.season,round:pk<=30?1:2,pick:pk};
  const total=(p.car||[]).reduce((a,r)=>{a.g+=r.s[0];a.pts+=r.s[2];return a},{g:0,pts:0});
  S.mp.done={no:p.no,pos:p.pos,season:S.season,pick:ok?pk:null,team:ok?pick(NBA):null,ovr:p.ovr,name:p.n,aw:(p.aw||[]).slice(),g:total.g,pts:total.pts,car:(p.car||[]).slice(),schools:S.mp.schools.slice()};
  mpRemove(p,ok?"Declared for the NBA draft":"Went pro overseas");
}
function mpTransfer(tid){
  const p=mpP();if(!p)return;mpAutoOff();
  const old=T(S.user),nw=T(tid),i=old.roster.indexOf(p);old.roster[i]=newPlayer(p.pos,recruitOvr(3,old),0,3,null,old);
  let j=-1,lo=999;nw.roster.forEach((q,k)=>{if(q.pos===p.pos&&q.ovr<lo&&!q.mp){lo=q.ovr;j=k}});if(j<0)j=nw.roster.length-1;
  p.no=freeNumber(nw,p);p.tr=true;nw.roster[j]=p;S.user=tid;S.mp.schools.push(tid);S.mp.tr=2;nw.plan=aiPlan(nw);nw.depth=null;old.depth=null;
  buildPL();RK.key=null;S.rc=null;
  news(`${p.n} transferred from ${old.name} to ${nw.name}.`);post({h:`@${p.n.replace(/\W/g,"")}${p.no}`,n:p.n,txt:`New chapter. ${nw.abbr} 🙏`,tag:"Portal"});
}
function renderMPEnd(){
  const D=S.mp.done,first=T(D.schools[0]);
  app.innerHTML=`${heroHTML(true)}<div class="phead" style="background:linear-gradient(135deg,${first.c1},#000)"><span class="pno">${D.pick?`#${D.pick}`:"🌍"}</span>
    <div><div class="eyebrow" style="color:#ffd34d">${D.pick?`${D.season} NBA Draft · Round ${D.pick<=30?1:2}`:"Career complete"}</div><h1 style="font-size:clamp(28px,7vw,48px)">${esc(D.name)}</h1>
    <div class="num" style="font-size:18px">${D.pick?`Selected ${ordinal(D.pick)} overall by ${esc(D.team)}`:"Went undrafted and signed overseas"}</div></div></div>
  <div class="statgrid"><div><span class="big">${D.g}</span><span>College games</span></div><div><span class="big">${f1(D.pts/Math.max(1,D.g))}</span><span>Career PPG</span></div><div><span class="big">${D.ovr}</span><span>Final OVR</span></div><div><span class="big">${D.aw.length}</span><span>Honors</span></div></div>
  <div class="grid2"><div class="panel"><h3>Schools</h3><div class="row">${D.schools.map(id=>badge(T(id))+" "+esc(T(id).name)).join(" → ")}</div>
    <h3>Seasons</h3><div class="tw"><table class="tbl"><tbody>${D.car.map(r=>{const g=Math.max(1,r.s[0]);return `<tr><td class="num">${seasonLabel(r.y)}</td><td>${badge(T(r.t))}</td><td class="n">${f1(r.s[2]/g)} ppg</td><td class="n">${f1((r.s[9]+r.s[10])/g)} rpg</td><td class="n">${f1(r.s[11]/g)} apg</td></tr>`}).join("")}</tbody></table></div></div>
  <div class="panel" data-c="amber"><h3>Honors</h3>${D.aw.length?`<div class="news">${D.aw.slice().reverse().map(x=>`<div>🏅 ${esc(x)}</div>`).join("")}</div>`:'<p class="muted">No awards, but you made it.</p>'}</div></div>
  ${legendButtons()}<div class="row" style="justify-content:center"><button class="btn big" data-act="menu">Main menu</button><button class="btn ghost big" data-act="mpNew">Start a new career</button></div>`;
}
function renderMPOff(){
  const me=T(S.user);
  app.innerHTML=`<div class="hub-head">${badge(me)}<div><div class="eyebrow">${seasonLabel(S.season)} offseason · My Player</div><h1 style="font-size:clamp(24px,5vw,36px)">Decision time</h1></div></div>${mpOffStep()}`;
}
function mpSeeOffers(){const S0=mpLeague(),keep=S;S=S0;MPC.offers=mpOffers(MPC.st,STAR_BASE[MPC.st]+4,MPC.pos,-1);S=keep;MPC.step="offers"}

// ===================== TITLE SCREEN =====================
// A broadcast-style opener: a perspective court drawn in light, a spinning ball, a scoreboard readout and a ticker.
let HERO=null;
function heroHTML(compact){
  return `<section class="hx ${compact?"compact":""}" aria-label="CBB Dynasty">
    <canvas class="hx-c" aria-hidden="true"></canvas><div class="hx-scan" aria-hidden="true"></div>
    <div class="hx-in">
      <div class="hx-top"><span class="hx-live"><i></i>Live</span><span>${seasonLabel(2027)} season</span><span class="hx-sep">//</span><span>Sim engine v2</span></div>
      <h1 class="hx-title"><span class="hx-cbb">CBB</span><span class="hx-dyn">Dynasty</span></h1>
      ${compact?"":`<p class="hx-sub">College basketball, simulated one possession at a time. Build a program, survive March, or call out a friend.</p>
      <div class="hx-stats">${[["174","Programs"],["15","Conferences"],["68","Team field"],["1","Champion"]].map(([n,l])=>`<div><b class="hx-num" data-to="${n}">${n}</b><span>${l}</span></div>`).join("")}</div>`}
    </div></section>
    ${compact?"":`<div class="hx-tick" aria-label="Scores from around the country (simulated)"><span class="hx-tl">Scores</span><div class="hx-tw"><div class="hx-tr">${tickerItems()}${tickerItems()}</div></div></div>`}`;
}
let TICK=null;
function tickerItems(){
  if(!TICK){const big=TEAMS0.map((r,i)=>({r,i})).filter(x=>x.r[4]>=78);TICK=[];
    for(let k=0;k<12;k++){const a=pick(big),b=pick(big);if(a===b)continue;const sa=62+Math.floor(Math.random()*30),sb=58+Math.floor(Math.random()*30);TICK.push({a:a.r,b:b.r,sa,sb:sb===sa?sb-3:sb,tag:pick(["FINAL","FINAL","FINAL/OT","FINAL"])})}}
  return TICK.map(x=>{const aw=x.sa>x.sb;return `<span class="hx-g"><em>${x.tag}</em><i style="background:${x.a[2]}"></i><b class="${aw?"w":""}">${esc(x.a[1])} ${x.sa}</b><i style="background:${x.b[2]}"></i><b class="${aw?"":"w"}">${esc(x.b[1])} ${x.sb}</b></span>`}).join("");
}
const ICON_BALL=`<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="26" fill="none" stroke="currentColor" stroke-width="3"/><path d="M6 32h52M32 6v52M13 14c9 8 9 28 0 36M51 14c-9 8-9 28 0 36" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>`;
const ICON_VS=`<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M6 16l10 32 10-32" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><path d="M56 20c-3-5-15-5-16 2-1 8 17 7 16 16-1 9-15 9-18 3" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><path d="M31 8l-4 12h6l-4 12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" opacity=".7"/></svg>`;
const ICON_MP=`<svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" aria-hidden="true"><path d="M17 6h14l2 5 7 3-3 9-4-1v20H15V22l-4 1-3-9 7-3z"/><text x="24" y="34" text-anchor="middle" font-family="Chakra Petch, sans-serif" font-weight="700" font-size="13" fill="currentColor" stroke="none">1</text></svg>`;
function renderMenu(){
  const d=h2hStore(),L=Array.isArray(SAVED)?SAVED.filter(x=>x.s):[],last=L[0]&&L[0].s?L[0].s:null,lt=last?last.teams[last.user]:null,mpl=(L.find(x=>x.s.mp&&!x.s.mp.done)||{}).s;
  return `<div class="modes">
    <button class="mode m-team" data-act="titleMode" data-m="team"><span class="mode-ring" aria-hidden="true"></span>
      <span class="mode-i">${ICON_BALL}</span><span class="mode-k">Mode 01 · Single player</span><b>My Team</b><span class="mode-d">You vs the bots. Recruit, win your league and chase a national title.</span>
      <span class="mode-f"><em>${lt?`${esc(lt.name)} · ${seasonLabel(last.season)}${L.length>1?` · +${L.length-1} more`:""}`:"Start a dynasty"}</em><span class="mode-go">Enter <i>→</i></span></span></button>
    <button class="mode m-h2h" data-act="titleMode" data-m="h2h"><span class="mode-ring" aria-hidden="true"></span>
      <span class="mode-i">${ICON_VS}</span><span class="mode-k">Mode 02 · Versus</span><b>Head to Head</b><span class="mode-d">You vs a real opponent. Send a challenge code, play their team, trade results.</span>
      <span class="mode-f"><em>Record ${d.w}-${d.l}${d.coach?` · Coach ${esc(d.coach)}`:""}</em><span class="mode-go">Enter <i>→</i></span></span></button>
    <button class="mode m-mp" data-act="titleMode" data-m="mp"><span class="mode-ring" aria-hidden="true"></span>
      <span class="mode-i">${ICON_MP}</span><span class="mode-k">Mode 03 · Career</span><b>My Player</b><span class="mode-d">Be one player. Pick a school, earn minutes, win awards and get drafted.</span>
      <span class="mode-f"><em>${mpl?`${esc(mpl.mp.name)} · ${esc(mpl.teams[mpl.user].name)}`:"Start a career"}</em><span class="mode-go">Enter <i>→</i></span></span></button></div>
  <div class="hx-feats">${[["68-team March Madness","bracket"],["NET & Quad 1 wins","chart"],["Player of the Year race","star"],["Recruiting & transfer portal","pen"],["Live play-by-play","live"]].map(([l])=>`<span>${esc(l)}</span>`).join("")}</div>`;
}
// The animated court. One loop at a time; it stops itself when the canvas leaves the page.
function startHero(){
  const c=app.querySelector(".hx-c");if(!c){HERO=null;return}
  if(HERO&&HERO.c===c)return;
  const reduce=matchMedia("(prefers-reduced-motion: reduce)").matches,ctx=c.getContext("2d");if(!ctx)return;
  const parts=[...Array(46)].map(()=>({x:Math.random(),y:Math.random(),s:.3+Math.random()*1.4,v:.02+Math.random()*.05,p:Math.random()*6.28}));
  const H={c,t0:performance.now()};HERO=H;
  const size=()=>{const r=c.getBoundingClientRect(),d=Math.min(3,window.devicePixelRatio||1);c.width=Math.max(1,r.width*d);c.height=Math.max(1,r.height*d);return d};
  let dpr=size(),lastW=c.clientWidth;
  function frame(now){
    if(HERO!==H||!c.isConnected){if(HERO===H)HERO=null;return}
    if(c.clientWidth!==lastW){lastW=c.clientWidth;dpr=size()}
    const t=(now-H.t0)/1000,W=c.width,Hh=c.height,u=dpr;ctx.clearRect(0,0,W,Hh);
    // Arena: deep navy, two spotlight cones
    const bg=ctx.createLinearGradient(0,0,0,Hh);bg.addColorStop(0,"#040713");bg.addColorStop(.55,"#0a1330");bg.addColorStop(1,"#03050c");ctx.fillStyle=bg;ctx.fillRect(0,0,W,Hh);
    for(const [sx,ph] of [[.22,0],[.78,2]]){const a=.10+.04*Math.sin(t*.7+ph),g=ctx.createRadialGradient(W*sx,-Hh*.1,0,W*sx,-Hh*.1,Hh*1.1);g.addColorStop(0,`rgba(160,200,255,${a})`);g.addColorStop(1,"rgba(160,200,255,0)");ctx.fillStyle=g;ctx.fillRect(0,0,W,Hh)}
    // Perspective court: x across (-25..25 ft), z down the floor (0..94 ft) away from the camera
    const cx=W*.5+Math.sin(t*.18)*W*.03,hor=Hh*.30,camZ=16+Math.sin(t*.12)*3,f=Hh*1.25,camY=14;
    const P=(x,z)=>{const d=z+camZ;return [cx+x*f/d,hor+camY*f/d]};
    const line=(pts,col,w,glow)=>{ctx.beginPath();pts.forEach(([x,z],i)=>{const [a,b]=P(x,z);i?ctx.lineTo(a,b):ctx.moveTo(a,b)});ctx.strokeStyle=col;ctx.lineWidth=w*u;ctx.shadowColor=col;ctx.shadowBlur=glow*u;ctx.stroke()};
    const arc=(x0,z0,r,a0,a1,n=40)=>[...Array(n+1)].map((_,i)=>{const a=a0+(a1-a0)*i/n;return [x0+Math.sin(a)*r,z0+Math.cos(a)*r]});
    // floor glow + boards
    ctx.shadowBlur=0;const fl=ctx.createLinearGradient(0,hor,0,Hh);fl.addColorStop(0,"rgba(245,184,61,.02)");fl.addColorStop(1,"rgba(245,184,61,.10)");
    ctx.beginPath();[[-25,0],[25,0],[25,94],[-25,94]].forEach(([x,z],i)=>{const [a,b]=P(x,z);i?ctx.lineTo(a,b):ctx.moveTo(a,b)});ctx.closePath();ctx.fillStyle=fl;ctx.fill();
    for(let x=-24;x<=24;x+=3)line([[x,0],[x,94]],"rgba(140,170,255,.06)",1,0);
    const cyan="rgba(110,210,255,.85)",dim="rgba(110,210,255,.35)",gold="rgba(255,196,80,.95)";
    line([[-25,0],[25,0],[25,94],[-25,94],[-25,0]],cyan,2,14);
    line([[-25,47],[25,47]],dim,1.6,8);line(arc(0,47,6,0,Math.PI*2),dim,1.6,8);
    for(const [z,dir] of [[0,1],[94,-1]]){const rz=z+dir*5.25;
      line([[-6,z],[-6,z+dir*19],[6,z+dir*19],[6,z]],dim,1.6,8);line(arc(0,z+dir*19,6,dir>0?-Math.PI/2:Math.PI/2,dir>0?Math.PI/2:Math.PI*1.5,24),dim,1.4,6);
      const a3=arc(0,rz,22.15,dir>0?-1.35:Math.PI-1.35,dir>0?1.35:Math.PI+1.35,48);line([[-21.65,z],...a3.map(([x,zz])=>[x,zz]).filter(([x])=>Math.abs(x)<=21.65),[21.65,z]].filter((p,i,A)=>i===0||i===A.length-1||Math.abs(p[0])<21.65),gold,2.2,18);
      line(arc(0,rz,.75,0,Math.PI*2,16),"rgba(255,140,60,.9)",2,10)}
    // scan sweep down the floor
    const sz=((t*14)%110)-8;if(sz>0&&sz<94)line([[-25,sz],[25,sz]],"rgba(180,235,255,.55)",2.4,22);
    ctx.shadowBlur=0;
    // particles
    for(const p of parts){if(!reduce){p.y-=p.v*.016;if(p.y<-.05){p.y=1.05;p.x=Math.random()}}const a=.25+.35*Math.sin(t*2+p.p);ctx.fillStyle=`rgba(200,225,255,${a})`;ctx.beginPath();ctx.arc(p.x*W,p.y*Hh,p.s*u,0,6.28);ctx.fill()}
    // the ball
    const narrow=W<620*u,br=narrow?Math.min(W*.15,Hh*.11):Math.min(W*.13,Hh*.26),bx=narrow?W*.76:W*.80,by=(narrow?Hh*.17:Hh*.42)+Math.sin(t*1.6)*br*.12,rot=t*.9;
    const halo=ctx.createRadialGradient(bx,by,br*.6,bx,by,br*2.2);halo.addColorStop(0,"rgba(255,150,60,.30)");halo.addColorStop(1,"rgba(255,150,60,0)");ctx.fillStyle=halo;ctx.fillRect(bx-br*2.3,by-br*2.3,br*4.6,br*4.6);
    const bg2=ctx.createRadialGradient(bx-br*.35,by-br*.4,br*.1,bx,by,br);bg2.addColorStop(0,"#ffb766");bg2.addColorStop(.6,"#e5701e");bg2.addColorStop(1,"#7a2f08");
    ctx.save();ctx.beginPath();ctx.arc(bx,by,br,0,6.28);ctx.fillStyle=bg2;ctx.fill();ctx.clip();
    ctx.strokeStyle="rgba(30,10,2,.85)";ctx.lineWidth=Math.max(2,br*.045);
    ctx.beginPath();ctx.moveTo(bx-br,by+Math.sin(rot)*br*.08);ctx.bezierCurveTo(bx-br*.3,by+Math.sin(rot)*br*.25,bx+br*.3,by+Math.sin(rot)*br*.25,bx+br,by+Math.sin(rot)*br*.08);ctx.stroke();
    for(let k=0;k<2;k++){const ph=rot+k*Math.PI,xo=Math.cos(ph)*br;ctx.beginPath();ctx.ellipse(bx+xo*.55,by,Math.abs(Math.sin(ph))*br*.55+br*.05,br,0,0,6.28);ctx.stroke()}
    const sh=ctx.createRadialGradient(bx-br*.4,by-br*.45,0,bx-br*.4,by-br*.45,br*.9);sh.addColorStop(0,"rgba(255,255,255,.35)");sh.addColorStop(1,"rgba(255,255,255,0)");ctx.fillStyle=sh;ctx.fillRect(bx-br,by-br,br*2,br*2);
    ctx.restore();ctx.beginPath();ctx.arc(bx,by,br,0,6.28);ctx.strokeStyle="rgba(255,210,150,.45)";ctx.lineWidth=1.5*u;ctx.stroke();
    if(!reduce)requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  // Count the scoreboard numbers up once.
  if(!reduce)app.querySelectorAll(".hx-num").forEach(el=>{const to=+el.dataset.to,t0=performance.now();const step=now=>{const k=Math.min(1,(now-t0)/1100);el.textContent=Math.round(to*(1-Math.pow(1-k,3)));if(k<1&&el.isConnected)requestAnimationFrame(step)};requestAnimationFrame(step)});
}

// ===================== VIEWS =====================
const app=document.getElementById("app");
const TAB_ICON={world:"🌎",staff:"📋",tools:"🧰",settings:"⚙️",records:"📜",recruit:"🎯",finance:"💵",town:"🏙️",films:"🎬",nil:"💰",conspiracy:"🕵️",mp:"⛹️",arena:"🏟️",feed:"💬",weekly:"🗞️",preseason:"📖",locker:"🤝",practice:"🏋️",uniforms:"👕",trophies:"🏆",home:"🏠",news:"📰",schedule:"📅",standings:"📊",top25:"🏅",bracket:"🏀",leaders:"⭐",roster:"👥",plan:"📋",coach:"🧢",history:"🏛️"};
const TABS=[["home","Home"],["mp","My Player"],["preseason","Preseason"],["news","News"],["weekly","This Week"],["schedule","Schedule"],["standings","Standings"],["world","Around CBB"],["top25","Rankings"],["bracket","Bracket"],["leaders","POY & stats"],["roster","Roster"],["practice","Practice"],["locker","Locker room"],["plan","Game plan"],["uniforms","Uniforms"],["coach","Coach"],["staff","Staff"],["arena","Arena"],["nil","NIL"],["feed","Courtside"],["conspiracy","Conspiracies"],["trophies","Trophy room"],["town","Town"],["films","Films"],["recruit","Recruiting"],["finance","Finances"],["records","Record book"],["tools","Tools"],["settings","Settings"],["history","History"]];
let lastView="",lastBase="",enterT=null,tabJump=false;
function viewKey(){if(S&&S.phase==="h2h"&&!WATCH)return "h2h";return S?[S.tab,S.phase,S.off&&S.off.step,S.pv,!!WATCH,S.selShow&&S.selShow.done,S.selShow&&S.selShow.step,S.ybView,S.magIntro].join("|"):"select|"+TITLE.mode+"|"+H2H.tab+"|"+!!H2H.result}
function render(){
  try{if(S){const t=T(S.user);document.body.style.setProperty("--tc1",t.c1);document.body.style.setProperty("--tc2",t.c2)}else{document.body.style.removeProperty("--tc1");document.body.style.removeProperty("--tc2")}}catch(e){}
  // Sideways-scrolling strips (menu, stat chips, step tabs) keep their scroll position across redraws.
  const KEEP=".navgroups,.navg .tabs,.chips,.hub-head+.tabs,.ar41",kept=app.querySelectorAll?[...app.querySelectorAll(KEEP)].map(e=>e.scrollLeft):[];
  OVRC=new Map();try{renderCore()}finally{OVRC=null}
  try{teamTheme();fabUpdate()}catch(e){}
  try{if(app.querySelectorAll)[...app.querySelectorAll(KEEP)].forEach((e,i)=>{if(kept[i])e.scrollLeft=kept[i];const on=e.querySelector(":scope>.tab.on,:scope .tab.on,:scope>.ar41-c.on");if(on&&e.scrollWidth>e.clientWidth+2){const l=on.offsetLeft-e.offsetLeft,r=l+on.offsetWidth;if(l<e.scrollLeft||r>e.scrollLeft+e.clientWidth)e.scrollLeft=Math.max(0,l-24)}})}catch(e){}
  try{if(!S||S.phase==="h2h"&&!WATCH)startHero()}catch(e){}
  try{const k=viewKey(),base=k.split("|").slice(1).join("|");
    // Switching tabs only fades the content area; a new screen gets the full entrance.
    if(k!==lastView&&S&&base===lastBase&&!WATCH){lastView=k;app.classList.remove("enter");const b=app.querySelector&&app.querySelector(".tabbody,.hubgrid");if(b)b.classList.add("swap")}
    else if(k!==lastView){lastView=k;lastBase=base;app.classList.remove("enter");void app.offsetWidth;app.classList.add("enter");clearTimeout(enterT);enterT=setTimeout(()=>app.classList.remove("enter"),700)}else app.classList.remove("enter")}catch(e){}
  if(tabJump){tabJump=false;const n=app.querySelector&&app.querySelector(".navgroups"),vis=n&&n.offsetParent!==null&&n.getClientRects().length;if(vis){const y=n.getBoundingClientRect().top+scrollY-8;if(scrollY>y+4)scrollTo({top:y,behavior:"instant"})}else if(scrollY>0)scrollTo({top:0,behavior:"instant"})}
}
function renderCore(){
  if(!S)return renderSelect();
  if(WATCH)return renderWatch();
  if(S.coachEnd)return renderEpilogue();
  if(S.ybView!=null)return renderYearbook();
  if(S.pv!=null)return renderPlayer();
  if(S.phase==="selection")return renderSelection();
  if(S.mp&&S.mp.done)return renderMPEnd();
  if(S.phase==="offseason"&&S.off&&S.off.step==="mp")return renderMPOff();
  if(S.phase==="offseason")return renderOff();
  if(S.magIntro===S.season&&S.phase==="regular"&&!S.results.length)return renderMagIntro();
  renderHub();
}
const plink=(id,n)=>`<button class="plink" data-act="player" data-id="${id}">${pfaceSm(id,n)}${esc(n)}</button>`;
function teamCell(id,extra){const t=T(id);return `<span class="row" style="gap:8px;flex-wrap:nowrap">${badge(t)}<span>${rankTag(id)}${esc(t.name)}${extra||""}</span></span>`}

function renderSelect(){
  if(TITLE.mode==="h2h")return renderH2H();
  if(TITLE.mode==="mp")return renderMPCreate();
  const menu=TITLE.mode==="menu";
  app.innerHTML=`
  ${heroHTML(!menu)}
  ${menu?renderMenu():`<div class="row" style="justify-content:space-between"><button class="btn ghost" data-act="titleMode" data-m="menu">← Home</button><span class="eyebrow">My Team · You vs the bots</span></div>
  ${slotsHTML()}
  <h2>Choose your program</h2>
  ${typeof realPick64==="function"?realPick64():""}${typeof elPick65==="function"?elPick65():""}
  <div class="tabs">${CONFS.map((c,ci)=>`<button class="tab" data-act="jump" data-id="conf-${ci}">${c}</button>`).join("")}</div>
  ${CONFS.map((c,ci)=>`<h3 id="conf-${ci}" class="sel-conf">${c} <span class="tag">${TIER_NAME[CONF_TIER[ci]]}</span></h3><div class="teams">${TEAMS0.map((r,i)=>({r,i})).filter(x=>x.r[5]===ci).map(({r,i})=>`
    <button class="team-card" data-act="pick" data-id="${i}" style="--tc:${r[2]}">
      <span class="logo" style="--b1:${r[2]};--b2:${r[3]}">${esc(r[1])}</span>
      <span style="min-width:0"><span class="name">${esc(r[0])}</span><br><span class="stars">${starStr(Math.round(presOf(r[4])))}</span></span>
      <span class="ovr"><small>OVR</small>${r[4]}</span>
    </button>`).join("")}</div>`).join("")}`}
  <p class="muted" style="font-size:13px">Ratings and players are made up for the game and reshuffle every new dynasty. Conference lineups follow the 2026-27 alignment where it's settled. Every league's tournament champion gets an automatic bid. Stars show program prestige, which helps recruiting.</p>
  <p style="margin:4px 0 0;text-align:center;font-size:11px;letter-spacing:.06em;color:var(--muted);opacity:.45">Created by Sammy Eyde III</p>`;
}
function unitBars(t){const u=units(t),L={PG:"PG",SG:"SG",SF:"SF",PF:"PF",C:"C",BN:"Bench"};return `<div class="units">${Object.keys(L).map(k=>`<span>${L[k]}</span><div class="bar"><i style="width:${clamp((u[k]-40)/59*100,0,100)}%"></i></div><span style="text-align:right">${u[k]}</span>`).join("")}</div>`}
function seedTag(id){const N=S.ncaa;return N&&N.seed[id]!=null?`<span class="seed">${N.seed[id]}</span> `:""}
function champHero(withBtn){
  const N=S.ncaa,ch=T(N.champ),f=(N.games[6]||[])[0],lo=f?T(f.h===ch.id?f.a:f.h):null,r=record(ch.id);
  const titles=(S.history||[]).filter(h=>h.champ===ch.id).length+(S.history.some(h=>h.season===S.season)?0:1);
  const top=S.poy&&S.poy[0];
  const facts=[`${r.w}-${r.l}`,`No. ${N.seed[ch.id]} seed`,ch.id===S.user||titles>1?`Title No. ${titles}`:"",top&&top.team===ch.id?`POY: ${top.name}`:""].filter(Boolean);
  return `<div class="champ" style="--c1:${ch.c1};--c2:${ch.c2}">
    <div style="font-size:clamp(56px,14vw,92px);line-height:1" aria-hidden="true">🏆</div>
    <div class="champ-kicker">${seasonLabel(S.season)} · One Shining Moment · ${esc(N.site)}</div>
    <div class="champ-title">National Champions</div>
    <div class="champ-team">${logo(ch)}${esc(ch.name)}</div>
    ${f?`<div class="champ-score">${esc(ch.abbr)} ${Math.max(f.hs,f.as)} · ${Math.min(f.hs,f.as)} ${esc(lo.abbr)}${f.ot?` (${f.ot>1?f.ot:""}OT)`:""}</div>`:""}
    <div class="champ-facts">${facts.map(x=>`<span>${esc(x)}</span>`).join("")}</div>
    ${ch.id===S.user?`<b style="font-family:var(--num);font-size:20px;letter-spacing:.06em">You cut down the nets!</b>`:""}
    ${withBtn?`<button class="btn big" data-act="offseason">Go to the offseason</button>`:""}</div>`;
}
function nextCard(){
  if(S.phase==="ncaa"&&S.ncaa.champ!=null)return champHero(true);
  const ug=userGame(),me=T(S.user);
  if(ug){
    const h=T(ug.h),a=T(ug.a),u=S.user,riv=rivalryOf(ug.h,ug.a),pH=winProb(ug.h,ug.a,ug.neutral),myP=ug.h===u?pH:1-pH,o=ug.h===u?ug.a:ug.h;
    const N=S.ncaa,nc=ug.type==="ncaa";
    const tag=isSeniorNight(ug)?"Senior Night":riv?(isRivalryWeek()?`Rivalry Week · ${riv}`:riv):nc&&N.seed[ug.h]!=null?`No. ${N.seed[ug.h]} vs No. ${N.seed[ug.a]}`:ug.type==="ct"?"Win or go home":rankOf(ug.h)<=25&&rankOf(ug.a)<=25?"Top 25 showdown":"";
    const chips=[];
    const site=ug.neutral?"n":ug.h===u?"h":"a",oq=quadOf(netOf(o),site);
    if(S.phase==="regular")chips.push(`<span class="gd-chip ${oq===1?"good":oq===4?"bad":""}" title="Quad is based on the opponent's NET rank and where the game is played">Quad ${oq} game</span>`);
    for(const id of [ug.a,ug.h]){const mo=(S.mo||{})[id]||0;if(Math.abs(mo)>=1.8)chips.push(`<span class="gd-chip ${mo>0?"good":"bad"}">${esc(T(id).abbr)} ${mo>0?"on a roll":"slumping"}</span>`)}
    const nr=netOf(u);if(S.phase!=="ncaa"&&nr>=35&&nr<=60&&(S.phase==="ctourn"||S.day>=18))chips.push(`<span class="gd-chip bad">On the bubble (NET ${nr})</span>`);
    if(isGameDay(ug))chips.push(`<span class="gd-chip good">College GameDay is here</span>`);
    {const rf=refFor(ug);chips.push(`<span class="gd-chip" title="${esc(rf.d)}">${rf.i} Refs: ${esc(rf.style)} · ${esc(rf.chief)}</span>`)}
    {const tv=tvFor(ug);if(tv)chips.push(`<span class="gd-chip good">📺 ${esc(tv.net)} · ${esc(tv.time)}</span>`)}
    if(isSeniorNight(ug)){const sn=seniorsOf(me);chips.push(`<span class="gd-chip good">Senior Night${sn.length?`: ${esc(sn.map(p=>p.n.split(" ").pop()).join(", "))}`:""}</span>`)}
    const fitO=schemeFits(me)[0][0],P=plan(u);if(P.o===fitO)chips.push(`<span class="gd-chip good">Your system fits</span>`);
    const inj=me.roster.filter(p=>p.inj&&starters(me).length&&depthOf(me,p.pos)[0]===p);if(inj.length)chips.push(`<span class="gd-chip bad">Missing ${esc(inj.map(p=>p.n.split(" ").pop()).join(", "))}</span>`);
    const half=(t,side)=>`<div class="gd-team ${side}">
      <span class="gd-rank">${nc&&N.seed[t.id]!=null?`No. ${N.seed[t.id]} seed`:rankOf(t.id)<=25?"#"+rankOf(t.id):"&nbsp;"}</span>
      ${logo(t)}<b class="gd-name${Math.max(...t.name.split(" ").map(w=>w.length))>=10?" xl":t.name.length>15?" lg":""}">${esc(t.name)}</b><span class="gd-rec">${recStr(t.id)} · OVR ${ovr(t)}</span>${t.id===u?'<span class="gd-you">Your team</span>':""}</div>`;
    const venue=ug.neutral?(ug.type==="reg"?`${esc(ug.label)} · Neutral site`:nc?esc(ug.label):`${esc(CONFS[ug.conf])} Tournament · Neutral site`):`${esc(h.arena)} · ${h.cap.toLocaleString("en-US")} fans · Crowd ${crowdOf(h)}/15${ug.h===u?" · Your home floor":""}`;
    return `<div class="gameday" style="--ta:${a.c1};--th:${h.c1}">
      <div class="gd-top"><span class="gd-label">${esc(ug.label)} · ${esc(phaseDate())}</span>${tag?`<span class="gd-tag">${esc(tag)}</span>`:""}</div>
      <div class="gd-match">${half(a,"away")}<div class="gd-mid"><span class="gd-at">${ug.neutral?"VS":"AT"}</span><span class="gd-kick">${esc(lineFor(ug.h,ug.a,ug.neutral))}</span></div>${half(h,"home")}</div>
      <div class="gd-odds"><div class="gd-stat"><span>NET rank</span><b>#${netOf(ug.a)} · #${netOf(ug.h)}</b></div>
        <div class="gd-stat grow"><span>Your win chance</span><div class="gd-bar"><i style="width:${Math.round(myP*100)}%"></i></div></div>
        <div class="gd-stat"><span>&nbsp;</span><b>${Math.round(myP*100)}%</b></div></div>
      <div class="gd-venue">${venue}</div>${coachLine()}
      ${chips.length?`<div class="gd-chips">${chips.join("")}</div>`:""}
      <details class="gd-more" ${S.gdOpen?"open":""}><summary>Game-day options<span>Uniform: ${esc((()=>{const U=uni(),k=U.pick;return k==="auto"?"Auto":(U.sets.find(x=>x.k===k)||{n:"Auto"}).n})())}${ug.h===S.user&&!ug.neutral?` · Theme night: ${(()=>{const X=ss(),c=X.theme[gameKey(ug)];return c?esc(THEMES.find(x=>x[0]===c)[1]):"none"})()}`:""}</span></summary>${uniPicker(ug)}${themePicker(ug)}</details>
      <div class="gd-actions"><button class="btn big" data-act="watch">Watch live</button><button class="btn ghost big" data-act="sim">Sim game</button></div>
      <div class="gd-links"><button class="linkbtn" data-act="tab" data-t="practice">Practice: ${esc(INTENSITY[prac().int].n)}${prac().drills.length?` · ${esc(prac().drills.slice(0,INTENSITY[prac().int].max).map(k=>DRILLS[k].n).join(", "))}`:""}</button><button class="linkbtn" data-act="tab" data-t="plan">Game plan: ${esc(OSCH[P.o].name)} · ${esc(DSCH[P.d].name)}</button>
        ${S.phase==="regular"&&S.day<NC_DAYS-1?`<button class="linkbtn" data-act="simTo" data-d="${NC_DAYS}">Sim to conference play</button>`:""}
        ${S.phase==="regular"&&S.day<DAYS-1?`<button class="linkbtn" data-act="simTo" data-d="${DAYS}">Sim to end of regular season</button>`:""}</div>
    </div>`;
  }
  let why="";
  if(S.phase==="ctourn"){const b=S.ct.br.find(b=>b.conf===me.conf);why=b.seeds.includes(S.user)?`${esc(me.name)} were knocked out of the ${esc(CONFS[me.conf])} Tournament. Watch the bubble.`:`${esc(me.name)} didn't make the ${esc(CONFS[me.conf])} Tournament.`}
  else if(S.phase==="ncaa")why=S.ncaa.seed[S.user]!=null?`${esc(me.name)} are out of the tournament. Watch the rest of March play out.`:`${esc(me.name)} missed the field. Watch the rest of March play out.`;
  else if(S.phase==="regular")why=`${esc(me.name)} have the day off.`;
  return `<div class="panel"><h3>${esc(roundName())}</h3><p>${why}</p><div class="row"><button class="btn" data-act="simRound">Sim ${S.phase==="regular"?"the day":esc(roundName().split(" · ").pop().toLowerCase())}</button>${S.phase==="ncaa"?`<button class="btn ghost" data-act="simRest">Sim to the champion</button>`:""}</div></div>`;
}
function renderHub(){
  const me=T(S.user),cr=confRec(S.user),u=S.user;
  const tabs=TABS.filter(([k])=>(k!=="bracket"||S.ncaa)&&(k!=="preseason"||(S.phase==="regular"&&!S.results.length))&&(k!=="weekly"||(S.weekly&&S.weekly.season===S.season))&&(k!=="mp"||isMP())&&!(isMP()&&MP_HIDE.has(k)));
  if(!tabs.some(([k])=>k===S.tab))S.tab="home";
  const jc=S.job.sec>=70?"good":S.job.sec>=45?"":"bad";
  const chip=(c,l,v)=>`<div class="chip" ${c?`data-c="${c}"`:""}><span>${l}</span><b>${v}</b></div>`;
  const groups=AREAS41.map(a=>[a[2],a[3]]);
  const side=S.tab==="home"?[gamedayCard(),gotwCard(),lastGameHTML(),arcsCard(),feedCard(),wireCard()].filter(Boolean):[];const B18=badgeTokens();
  app.innerHTML=`
  <div class="teamband" style="--t1:${me.c1};--t2:${me.c2}" data-wm="${esc(me.abbr)}">
    ${logo(me)}
    <div style="min-width:0"><div class="eyebrow tb-eyebrow">CBB Dynasty · ${seasonLabel(S.season)} · ${esc(phaseDate())}</div>
    <h1 class="tb-name">${esc(me.name)}</h1><div class="tb-sub">${!isMP()&&(S.coach.name||S.coach.dem)?`${S.coach.name?`Coach ${esc(S.coach.name)}`:"Coach"}${S.coach.dem?` ${DEMEANOR[S.coach.dem].i}`:""} · `:""}${esc(CONFS[me.conf])} · <span class="stars">${starStr(presStars(me))}</span> program · ${esc(roundName())}</div></div>
  </div>
  <div class="chips">
    ${chip("good","Record",`${recStr(u)} <small>(${cr.w}-${cr.l} conf)</small>`)}
    ${chip("","AP rank",rankOf(u)<=25?"#"+rankOf(u):"NR")}
    ${chip("blue","NET",`#${netOf(u)}`)}
    ${chip("blue","SOS",`#${sosR(u)}`)}
    ${chip("blue","Team OVR",ovr(me))}
    ${isMP()?chip("amber","My OVR",mpP()?mpP().ovr:"-"):chip(jc,"Job",`${secLabel(S.job.sec)} <small>${Math.round(S.job.sec)}</small>`)}
    ${S.coach.pts&&!isMP()?chip("","Skill points",S.coach.pts):""}
  </div>
  ${breakingTicker()}
  <nav class="navgroups" aria-label="Sections">${groups.map(([g,ks])=>{const items=tabs.filter(([k])=>ks.includes(k));return items.length?`<div class="navg"><span class="navl">${g}</span><div class="tabs" role="tablist">${items.map(([k,l])=>`<button class="tab ${S.tab===k?"on":""}" role="tab" aria-selected="${S.tab===k}" data-act="tab" data-t="${k}"><span class="ti" aria-hidden="true">${TAB_ICON[k]}</span>${l}${k==="feed"&&S.tab!=="feed"&&feedUnread()?`<span class="nbadge">${Math.min(99,feedUnread())}</span>`:dotHTML(S.tab!==k&&hasDot(k,B18))}</button>`).join("")}</div></div>`:""}).join("")}</nav>
  <div id="saveWarn" class="panel warn" ${saveErr?"":"hidden"}><b>Your progress isn't saving.</b><p>This browser's storage is full or turned off. Free up space or leave private browsing mode, then keep playing to save again.</p></div>
  ${S.tab==="home"?`<div class="hubgrid solo"><div class="hubmain">${isMP()?mpCard():""}${canEditSched()&&!isMP()?preSchedStep():`${mediaDayCard()}${mmCard()}${exhCard()}${bcOpen()?bcCallout():""}${(()=>{const ug=userGame();return isMP()?"":pressCard()})()}${S.phase==="ncaa"?tourneyCentral():""}${nextCard()}${dashHTML()}${(()=>{const ug=userGame();return ug?hypeCard(ug)+rivalryCard(ug)+rivalCoachCard(ug):""})()}${S.phase==="regular"&&S.day===0?coachTip():""}${ctPanel()}`}${side.length?`<details class="moreh" ${S.moreH?"open":""}><summary>More from around the game</summary><div class="moreh-in">${S.moreH?side.join(""):""}</div></details>`:""}</div></div>`
    :`<section class="tabbody">${({nil:tabNIL,trophies:()=>trophyShelf()+tabTrophies(),bracket:()=>tourneyCentral()+tabBracket(),conspiracy:tabConspiracy,mp:tabMP,arena:()=>tabArena()+namingHTML()+courtDesigner()+studentExtras(),feed:()=>(S.phase==="regular"?debateCard():"")+tabFeed(),weekly:tabWeekly,preseason:tabPreseason,locker:lockerTab,practice:tabPractice,uniforms:tabUniforms,news:tabNews,schedule:tabSchedule,standings:tabStandings,top25:tabTop25,leaders:tabLeaders,roster:()=>dwinCard()+tabRoster()+anaHTML(),plan:()=>tabPlan()+pbookHTML(),coach:()=>tabCoach()+retireHTML(),history:()=>tabHistory()+rulesHTML(),town:townHTML,films:filmsHTML,recruit:()=>rtHTML(),finance:()=>finHTML(),staff:()=>staffHTML(),tools:()=>toolsHTML(),records:()=>recHTML(),world:()=>(typeof world59==="function"?world59():""),settings:()=>settingsHTML()})[S.tab]()}</section>`}
  ${botbarHTML(tabs)}`;
}
function coachTip(){
  const me=T(S.user),f=schemeFits(me)[0][0],d=defFits(me)[0][0],P=plan(S.user);
  return `<div class="panel" data-c="amber"><h3>Before the opener</h3><p>Your roster fits the <b>${esc(OSCH[f].name)}</b> offense and <b>${esc(DSCH[d].name)}</b> defense best. You're running ${esc(OSCH[P.o].name)} and ${esc(DSCH[P.d].name)}.${S.coach.pts?` You also have ${S.coach.pts} skill points to spend.`:""}</p>
    <div class="row"><button class="small-btn" data-act="tab" data-t="plan">Set the game plan</button>${S.coach.pts?`<button class="small-btn" data-act="tab" data-t="coach">Spend skill points</button>`:""}<button class="small-btn" data-act="tab" data-t="roster">Set the rotation</button>${S.coach.dem?"":`<button class="small-btn" data-act="tab" data-t="coach">Pick your coach's demeanor</button>`}</div></div>`;
}
function ctPanel(){
  if(S.phase!=="ctourn")return "";const b=S.ct.br.find(b=>b.conf===T(S.user).conf);
  return `<div class="panel"><h3>${esc(CONFS[b.conf])} Tournament</h3><div class="tw"><table class="tbl"><tbody>${b.seeds.map((id,i)=>`<tr class="${id===S.user?"me":""}"><td class="n">${i+1}</td><td>${teamCell(id)}</td><td class="n">${b.alive.includes(id)?'<span class="tag good">Alive</span>':'<span class="tag">Out</span>'}</td></tr>`).join("")}</tbody></table></div></div>`;
}
function wireCard(){
  const W=(S.wire||[]).slice(0,6);if(!W.length)return "";
  return `<div class="panel" data-c="blue"><h3>Around the country</h3><div class="heads">${W.map(h=>`<div><span class="tag ${h.tag==="Upset"?"bad":h.tag==="Injury"?"bad":h.tag==="Star"?"amber":""}">${esc(h.tag)}</span><span>${h.pid&&PL[h.pid]?`<button class="plink" data-act="player" data-id="${h.pid}">${esc(h.text)}</button>`:esc(h.text)}</span></div>`).join("")}</div></div>`;
}
function resultCell(g,id){const ms=g.h===id?g.hs:g.as,ts=g.h===id?g.as:g.hs;return `<span class="wl ${ms>ts?"w":"l"}">${ms>ts?"W":"L"} ${ms}-${ts}${g.ot?` ${g.ot>1?g.ot:""}OT`:""}</span>`}
function tabSchedule(){
  const u=S.user;
  const rows=S.schedule.map((d,i)=>{
    const p=d.find(p=>p[0]===u||p[1]===u);if(!p)return `<tr><td class="sub">${esc(fmtDate(dayDate(i)))}</td><td class="muted">Off</td><td class="hm"></td><td></td></tr>`;
    const home=p[0]===u,o=home?p[1]:p[0],riv=rivalryOf(p[0],p[1]),ev=p[2],conf=T(o).conf===T(u).conf;
    const res=S.results.find(g=>g.day===i&&g.h===p[0]&&g.a===p[1]),qd=quadOf(netOf(o),ev?"n":home?"h":"a");
    return `<tr class="${S.phase==="regular"&&i===S.day?"me":""}"><td class="sub">${esc(fmtDate(dayDate(i)))}</td><td>${ev?"vs":home?"vs":"at"} ${rankTag(o)}${esc(T(o).name)} ${ev?`<span class="tag">${esc(EVENTS[ev-1])}</span>`:conf?"":'<span class="tag">Non-conf</span>'} ${riv?`<span class="tag amber">${esc(riv)}</span>`:""}</td><td class="n hm"><span class="sub">NET ${netOf(o)}</span> <span class="tag q${qd}">Q${qd}</span></td><td class="n">${res?resultCell(res,u):'<span class="muted">—</span>'}</td></tr>`;
  }).join("");
  const post=S.results.filter(g=>g.type!=="reg"&&(g.h===u||g.a===u)).map(g=>`<tr><td></td><td>${esc(g.label)}: vs ${esc(T(g.h===u?g.a:g.h).name)}</td><td class="n">${resultCell(g,u)}</td></tr>`).join("");
  const me=T(u);
  return `${schedEditor()}<div class="grid2">
    <div class="panel"><h3>${seasonLabel(S.season)} schedule</h3><div class="tw"><table class="tbl"><tbody>${rows}${post}</tbody></table></div></div>
    <div class="hubside">${sosPanel(u)}<div class="panel"><h3>Starting five & bench</h3>${unitBars(me)}<p class="muted" style="font-size:13px">If a starter is hurt, the next player on your depth chart takes his minutes.</p></div>
      <div class="panel"><h3>Home court</h3><p>${esc(me.arena)} · ${me.cap.toLocaleString("en-US")} fans · Crowd ${crowdOf(me)}/15</p><p class="muted" style="font-size:13px">A louder building is worth more at home: roughly ${f1(HFA_PTS(me.hfa))} points a game for you. Feast Week events and all postseason games are on neutral floors.</p></div></div>
  </div>`;
}
function tabStandings(){
  const RD=rankData();
  // With 31 conferences, show one at a time (yours first), or all of them.
  const live=CONFS.map((c,ci)=>ci).filter(ci=>S.teams.some(t=>t.conf===ci)),mine=T(S.user).conf,sel=S.stConf??mine,show=sel==="all"?[mine,...live.filter(c=>c!==mine)]:[sel];
  return `<div class="tabs cfilt">${[["all","All"],...live.map(ci=>[ci,CONFS[ci]])].map(([k,n])=>`<button class="uchip ${String(sel)===String(k)?"on":""}" data-act="stConf" data-k="${k}">${esc(n)}</button>`).join("")}</div>
  <div class="grid2">${show.map(ci=>[CONFS[ci],ci]).map(([c,ci])=>`<div class="panel"><h3>${c}</h3><div class="tw"><table class="tbl">
    <thead><tr><th>Team</th><th class="n">Conf</th><th class="n">All</th><th class="n">NET</th><th class="n hm">SOS</th></tr></thead><tbody>
    ${confStandings(ci).map(id=>{const cr=confRec(id);return `<tr class="${id===S.user?"me":""}"><td>${teamCell(id,S.ct&&S.ct.br[ci].champ===id?' <span class="tag amber">Champ</span>':S.regChamps&&S.regChamps[ci]===id?' <span class="tag">Reg. season</span>':"")}</td><td class="n">${cr.w}-${cr.l}</td><td class="n">${recStr(id)}</td><td class="n sub">${RD.netRank[id]}</td><td class="n hm">${sosTag(id)}</td></tr>`}).join("")}
    </tbody></table></div></div>`).join("")}</div>`;
}
function quadStr(id){const q=rankData().q[id];return {q1:`${q.w[0]}-${q.l[0]}`,q2:`${q.w[1]}-${q.l[1]}`,bad:q.l[2]+q.l[3]}}
function tabTop25(){
  const which=S.poll||"ap",A=S.ap||{pts:{},fpv:{},prev:{}},RD=rankData();
  const toggle=`<div class="aggr">${[["ap","AP Poll"],["ballot","Your ballot"],["net","NET"],["sos","Schedule strength"],["recruit","Recruiting"],["bracket","Bracketology"]].map(([k,l])=>`<button class="tab ${which===k?"on":""}" data-act="poll" data-p="${k}">${l}</button>`).join("")}</div>`;
  if(which==="ballot")return `<div class="row" style="justify-content:flex-end">${toggle}</div>${ballotHTML()}`;
  if(which==="ap"){
    const mv=(id,i)=>{const pr=A.prev[id];if(!pr||pr>25)return S.results.length?'<span class="mv up">NEW</span>':"";const d=pr-(i+1);return d>0?`<span class="mv up">▲${d}</span>`:d<0?`<span class="mv dn">▼${-d}</span>`:'<span class="mv">–</span>'};
    return `<div class="panel"><div class="row" style="justify-content:space-between"><h3>AP Top 25 · Week ${S.apWeek||1}</h3>${toggle}</div><div class="tw"><table class="tbl"><thead><tr><th class="n">#</th><th>Team</th><th class="n">Record</th><th class="n hm">Points</th><th class="n"></th><th class="n">NET</th><th class="n hm">SOS</th><th class="hm">Conf</th></tr></thead><tbody>
    ${rankIds().slice(0,25).map((id,i)=>`<tr class="${id===S.user?"me":""}"><td class="n">${i+1}</td><td><span class="row" style="gap:8px;flex-wrap:nowrap">${badge(T(id))}${esc(T(id).name)}${A.fpv[id]?` <span class="sub">(${A.fpv[id]})</span>`:""}</span></td><td class="n">${recStr(id)}</td><td class="n hm">${(A.pts[id]||0).toLocaleString("en-US")}</td><td class="n">${mv(id,i)}</td><td class="n sub">${RD.netRank[id]}</td><td class="n hm">${sosTag(id)}</td><td class="sub hm">${esc(CONFS[T(id).conf])}</td></tr>`).join("")}
    </tbody></table></div><p class="muted" style="font-size:13px">62 media voters rank their top 25 each week. Numbers in parentheses are first-place votes. ${rankOf(S.user)>25?`${esc(T(S.user).name)} are unranked (No. ${rankOf(S.user)} in the voting).`:""}</p></div>`;
  }
  if(which==="sos")return tabSOS(toggle);
  if(which==="recruit")return tabRecruiting(toggle);
  if(which==="net"){
    const ids=RD.netOrder.slice(0,50);if(!ids.includes(S.user))ids.push(S.user);
    return `<div class="panel"><div class="row" style="justify-content:space-between"><h3>NET rankings</h3>${toggle}</div><div class="tw"><table class="tbl"><thead><tr><th class="n">NET</th><th>Team</th><th class="n">Record</th><th class="n">Quad 1</th><th class="n hm">Quad 2</th><th class="n">Q3-4 losses</th><th class="n hm">SOS</th></tr></thead><tbody>
    ${ids.map(id=>{const q=quadStr(id);return `<tr class="${id===S.user?"me":""}"><td class="n">${RD.netRank[id]}</td><td>${teamCell(id)}</td><td class="n">${recStr(id)}</td><td class="n">${q.q1}</td><td class="n hm">${q.q2}</td><td class="n ${q.bad?"sec-bad":""}">${q.bad}</td><td class="n hm">${sosTag(id)}</td></tr>`}).join("")}
    </tbody></table></div><p class="muted" style="font-size:13px">The NET is what the selection committee uses. It only looks at this season: scoring margin adjusted for opponent and site, winning percentage, Quad 1 wins and bad losses. A Quad 1 game is against a top-${QUAD[0][0]} NET team at home, top-${QUAD[0][1]} on a neutral floor, or top-${QUAD[0][2]} on the road.</p></div>`;
  }
  const F=projectField(S.phase!=="regular"),seedOf={};F.lines.forEach((l,i)=>l.forEach(x=>{if(x&&x.pi)x.pi.forEach(id=>seedOf[id]=i+1);else if(x!=null)seedOf[x]=i+1}));
  const mine=seedOf[S.user];
  const cell=x=>x&&x.pi?`<span class="sub">${x.pi.map(id=>`<span style="${id===S.user?"color:var(--amber);font-weight:700":""}">${esc(T(id).abbr)}</span>`).join(" / ")}</span>`:x!=null?`<span class="row" style="gap:6px;flex-wrap:nowrap;${x===S.user?"color:var(--amber);font-weight:700":""}">${badge(T(x))}<span class="hm">${esc(T(x).name)}</span></span>`:"";
  return `<div class="panel"><div class="row" style="justify-content:space-between"><h3>Bracketology</h3>${toggle}</div>
    <p>${mine?`If the season ended today, <b>${esc(T(S.user).name)}</b> would be a <b style="color:var(--amber)">No. ${mine} seed</b>${F.lastIn.includes(S.user)?" and one of the last four in":""}.`:F.firstOut.includes(S.user)?`<b>${esc(T(S.user).name)}</b> are one of the first four teams out.`:`<b>${esc(T(S.user).name)}</b> are not in the projected field.`} Leaders of each conference stand in for the automatic bids until the tournaments are played.</p>
    <div class="tw"><table class="tbl"><thead><tr><th class="n">Seed</th><th colspan="4">Teams</th></tr></thead><tbody>
    ${F.lines.map((l,i)=>`<tr><td class="n"><span class="seed">${i+1}</span></td>${l.map(x=>`<td>${cell(x)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
    <div class="grid2"><div><h3>Last four in</h3><p>${F.lastIn.map(id=>esc(T(id).name)).join(", ")}</p></div><div><h3>First four out</h3><p>${F.firstOut.map(id=>esc(T(id).name)).join(", ")}</p></div></div></div>`;
}
function bGame(g,me){
  const N=S.ncaa,row=id=>{const won=g.winner!=null&&g.winner===id,lost=g.winner!=null&&g.winner!==id,sc=g.winner!=null?(id===g.h?g.hs:g.as):"";return `<div class="bt ${won?"won":""} ${lost?"lost":""}"><span class="seed">${N.seed[id]}</span><b>${esc(T(id).name)}</b><span class="sc">${sc}</span></div>`};
  return `<div class="bg ${g.h===S.user||g.a===S.user?"me":""}">${row(g.h)}${row(g.a)}</div>`;
}
function roundGames(r){const N=S.ncaa;if(N.games[r])return N.games[r];if(r===N.round&&N.cur)return N.cur;return null}
function tabBracket(){
  const N=S.ncaa;if(!N)return "";
  const reg=ri=>{const cols=[1,2,3,4].map(r=>{const gs=roundGames(r),per=8>>(r-1);const list=gs?gs.slice(ri*per,ri*per+per):[];
      return `<div class="rcol"><h4>${NCAA_ROUNDS[r]}</h4>${list.length?list.map(g=>bGame(g)).join(""):'<span class="sub">TBD</span>'}</div>`}).join("");
    return `<div class="panel region"><h3>${REGIONS[ri]} Region</h3><div class="tw"><div class="rgrid">${cols}</div></div></div>`};
  const ff=roundGames(5),fin=roundGames(6),f4=roundGames(0);
  return `${bcPanel()}${N.champ!=null?champHero(false):""}
    <div class="panel"><h3>Final Four · ${esc(N.site)}</h3><div class="ffour">${ff?ff.map(g=>bGame(g)).join(""):'<span class="sub">The Final Four is set after the Elite Eight.</span>'}${fin?`<div><span class="eyebrow">National Championship</span>${fin.map(g=>bGame(g)).join("")}</div>`:""}</div></div>
    ${[0,1,2,3].map(reg).join("")}
    <div class="panel"><h3>First Four · Dayton</h3><div class="ffour">${(f4||[]).map(g=>bGame(g)).join("")}</div></div>`;
}
function leaderTable(title,fn,fmt,min){
  const list=allPlayers().filter(([p,t])=>p.s.g>=Math.max(1,Math.floor(gamesPlayed(t.id)*.5))&&(!min||min(p))).sort((a,b)=>fn(b[0])-fn(a[0])).slice(0,8);
  return `<div class="panel"><h3>${title}</h3><div class="tw"><table class="tbl"><tbody>${list.map(([p,t])=>`<tr class="${t.id===S.user?"me":""}"><td>${plink(p.id,p.n)} <span class="sub">${p.pos} · ${esc(t.abbr)}</span></td><td class="n">${fmt(p)}</td></tr>`).join("")}</tbody></table></div></div>`;
}
function tabLeaders(){
  const done=!!S.poy,w=done?S.poy.map(x=>({pid:x.pid,n:x.name,pos:x.pos,tid:x.team,line:x.line})):poyWatch(8).map(x=>({pid:x.p.id,n:x.p.n,pos:x.p.pos,tid:x.t.id,line:statLine(x.p),v:x.v}));
  const any=S.results.length>0,top=w[0]&&w[0].v||1;
  const board=`<div class="poy"><div class="poy-head"><div style="font-size:44px;line-height:1" aria-hidden="true">🏀</div><div class="eyebrow">${done?seasonLabel(S.season):`${seasonLabel(S.season)} · ${esc(phaseDate())}`}</div><div class="poy-title">${done?"Player of the Year":"Player of the Year Watch"}</div></div>
    ${any?w.map((x,i)=>{const t=T(x.tid);return `<div class="poy-row ${x.tid===S.user?"mine":""}"><span class="rk">${i+1}</span><div style="min-width:0">${PL[x.pid]?plink(x.pid,x.n):esc(x.n)} <span class="sub">${x.pos} · ${esc(t.abbr)}</span><div class="ln">${esc(x.line)}</div>${!done?`<div class="hbar"><i style="width:${Math.max(6,Math.round(100*x.v/top))}%"></i></div>`:""}</div>${badge(t)}</div>`}).join(""):'<p class="muted" style="text-align:center">Play a game to start the race.</p>'}</div>`;
  if(!any)return board;
  const pg=k=>p=>p.s[k]/Math.max(1,p.s.g);
  return board+watchLists()+`${S.dpoy||S.froy?`<div class="grid2">${S.dpoy?`<div class="panel" data-c="blue"><h3>Defensive Player of the Year</h3><p>${plink(S.dpoy.pid,S.dpoy.name)} <span class="sub">${S.dpoy.pos} · ${esc(T(S.dpoy.team).abbr)} · ${esc(S.dpoy.line)}</span></p></div>`:""}${S.froy?`<div class="panel" data-c="blue"><h3>Freshman of the Year</h3><p>${plink(S.froy.pid,S.froy.name)} <span class="sub">${S.froy.pos} · ${esc(T(S.froy.team).abbr)} · ${esc(S.froy.line)}</span></p></div>`:""}</div>`:""}${S.aa?`<div class="grid2">${S.aa.map((L,i)=>`<div class="panel" data-c="amber"><h3>${i?"Second":"First"}-team All-America</h3><div class="tw"><table class="tbl"><tbody>${L.map(x=>`<tr class="${x.team===S.user?"me":""}"><td>${plink(x.pid,x.name)} <span class="sub">${x.pos} · ${esc(T(x.team).abbr)}</span></td><td class="sub">${esc(x.line)}</td></tr>`).join("")}</tbody></table></div></div>`).join("")}</div>`:""}
  <div class="grid2">
    ${leaderTable("Points per game",pg("pts"),p=>f1(pg("pts")(p)))}
    ${leaderTable("Rebounds per game",p=>(p.s.orb+p.s.drb)/Math.max(1,p.s.g),p=>f1((p.s.orb+p.s.drb)/Math.max(1,p.s.g)))}
    ${leaderTable("Assists per game",pg("ast"),p=>f1(pg("ast")(p)))}
    ${leaderTable("Three-pointers made",p=>p.s.tpm,p=>`${p.s.tpm} <span class="sub">${pct(p.s.tpm,p.s.tpa)}%</span>`)}
    ${leaderTable("Blocks per game",pg("blk"),p=>f1(pg("blk")(p)))}
    ${leaderTable("Steals per game",pg("stl"),p=>f1(pg("stl")(p)))}
    ${leaderTable("Field goal % (5+ makes a game)",p=>p.s.fgm/Math.max(1,p.s.fga),p=>pct(p.s.fgm,p.s.fga)+"%",p=>p.s.fgm>=5*Math.max(1,p.s.g))}
    ${leaderTable("Free throw % (2+ makes a game)",p=>p.s.ftm/Math.max(1,p.s.fta),p=>pct(p.s.ftm,p.s.fta)+"%",p=>p.s.ftm>=2*Math.max(1,p.s.g))}
  </div>`;
}
function tabRoster(){
  const me=T(S.user),u=units(me),gp=gamesPlayed(S.user);
  const row=(p,i,list)=>{const st=i===0&&!p.inj;
    return `<tr><td class="n">${p.acad?`<span class="tag bad">Acad ${p.acad}g</span>`:p.rsNow?'<span class="tag amber">RS</span>':p.inj?`<span class="tag bad">Out ${p.inj}g</span>`:st?'<span class="tag good">Start</span>':`<span class="sub">${i+1}</span>`}</td>
    <td>${S.editing===p.id?`<span class="row" style="gap:6px;flex-wrap:nowrap"><input id="nm-${p.id}" class="nm" value="${esc(p.n)}" maxlength="28" aria-label="New name for ${esc(p.n)}"><button class="small-btn" data-act="saveName" data-id="${p.id}">Save</button><button class="small-btn" data-act="cancelName">Cancel</button></span>`:
      `<span class="sub num">#${p.no}</span> ${plink(p.id,p.n)} ${badgeIcons(p)} <button class="edit" data-act="editName" data-id="${p.id}" aria-label="Edit ${esc(p.n)}'s name" title="Edit name">✎</button>
      <div class="sub">${esc(archName(p))} · ${htStr(p.ht)} · <span class="stars" style="font-size:12px">${"★".repeat(p.st)}</span>${recTag(p)}${p.tr?' <span class="tag">Transfer</span>':""}${p.kind?` <span class="tag">${p.flag} ${p.kind==="juco"?"JUCO":esc(p.from)}</span>`:""}</div>`}</td>
    <td class="n">${clsLabel(p)}</td><td class="n"><b>${p.ovr}</b></td><td class="sub hm">${p.s.g?`${f1(p.s.min/60/p.s.g)} min · ${esc(statLine(p))}`:"—"}</td>
    <td class="n"><button class="small-btn" data-act="depth" data-id="${p.id}" data-d="-1" ${i===0?"disabled":""} aria-label="Move ${esc(p.n)} up">▲</button> <button class="small-btn" data-act="depth" data-id="${p.id}" data-d="1" ${i===list.length-1?"disabled":""} aria-label="Move ${esc(p.n)} down">▼</button></td></tr>`};
  return `<div class="panel"><div class="row" style="justify-content:space-between"><h3>${esc(me.name)} rotation · ${me.roster.length} scholarships</h3><button class="small-btn" data-act="depthAuto">Auto-sort by rating</button></div>
    <div class="tw"><table class="tbl rost"><tbody>
    ${POS.map(pos=>{const list=depthOf(me,pos);return `<tr class="poshead"><td colspan="6">${POS_NAME[pos]} <span class="sub">· starter ${u[pos]}</span></td></tr>${list.map((p,i)=>row(p,i,list)).join("")}`}).join("")}
    </tbody></table></div>
    <p class="muted" style="font-size:13px">The top player at each spot starts and plays about 30 minutes. The next one off the bench gets most of the rest, more if he's close in rating. Foul trouble and blowouts shake up the minutes. Use ▲▼ to set your depth chart. Tap a name for his player page, or ✎ to rename him.${gp?"":" "}</p></div>`;
}
function skillsHTML(){
  return `<p>You have <b style="color:var(--amber)">${S.coach.pts}</b> skill point${S.coach.pts===1?"":"s"}. You earn more each season from wins, NCAA bids and deep runs.</p>
  <div class="skills">${Object.entries(SKILLS).map(([k,[n,d]])=>`<div class="skill"><b>${n}</b><span class="muted" style="font-size:13.5px">${d}</span>
    <div class="row" style="justify-content:space-between"><span class="pips">${[0,1,2].map(i=>`<i class="${i<S.coach[k]?"on":""}"></i>`).join("")}</span>
    <button class="small-btn" data-act="skill" data-k="${k}" ${S.coach.pts<1||S.coach[k]>=3?"disabled":""}>${S.coach[k]>=3?"Maxed":"Upgrade · 1 pt"}</button></div></div>`).join("")}</div>`;
}
function facHTML(canBuy){
  const pts=canBuy?S.off.points:0;
  return `<div class="skills">${Object.entries(FAC).map(([k,[n,d]])=>{const l=fac(k),c=FAC_COST[l];
    return `<div class="skill"><b>${n}</b><span class="muted" style="font-size:13.5px">${d}</span>
    <div class="row" style="justify-content:space-between"><span class="pips">${[0,1,2].map(i=>`<i class="${i<l?"on":""}"></i>`).join("")}</span>
    ${canBuy?`<button class="small-btn" data-act="fac" data-k="${k}" ${l>=3||pts<c?"disabled":""}>${l>=3?"Maxed":`Build · ${c} pts`}</button>`:`<span class="sub">Level ${l}/3</span>`}</div></div>`}).join("")}</div>`;
}
function teamTotals(id){const t=T(id),o={pts:0,fgm:0,fga:0,tpm:0,tpa:0,ftm:0,fta:0,orb:0,drb:0,ast:0,to:0,stl:0,blk:0};for(const p of t.roster)for(const k in o)o[k]+=p.s[k]||0;return o}
function tabPlan(){
  const P=plan(S.user),me=T(S.user),fo=schemeFits(me),fd=defFits(me),k=skillProfile(me),gp=gamesPlayed(S.user);
  const tt=teamTotals(S.user),opts=S.results.filter(g=>g.h===S.user||g.a===S.user),pa=opts.reduce((s,g)=>s+(g.h===S.user?g.as:g.hs),0);
  return `<div class="panel" data-c="amber"><h3>Offensive system</h3>
    <p class="muted" style="font-size:13.5px">Your system sets the shot diet and pace, and some systems beat certain defenses. Your starters: 3-point ${Math.round(k.thr)} · Finishing ${Math.round(k.ins)} · Passing ${Math.round(k.pas)} · Rebounding ${Math.round(k.reb)}. The best fit gets a small boost every game.</p>
    <div class="schemes">${Object.entries(OSCH).map(([key,sc])=>`<button class="scheme ${P.o===key?"on":""}" data-act="osch" data-k="${key}" aria-pressed="${P.o===key}">
      <span class="row" style="justify-content:space-between;width:100%"><b>${sc.name}</b>${key===fo[0][0]?'<span class="tag good">Best fit</span>':""}</span>
      <small>${sc.desc}</small><small class="muted">Needs: ${sc.fitTxt} · about ${Math.round(sc.mix.three*100)}% threes</small></button>`).join("")}</div></div>
  <div class="panel"><h3>Tempo</h3><div class="aggr">${TEMPO.map(([n],i)=>`<button class="tab ${P.tempo===i?"on":""}" data-act="tempo" data-v="${i}" aria-pressed="${P.tempo===i}">${n}</button>`).join("")}</div><p>${esc(TEMPO[P.tempo][2])}</p>
    <p class="muted" style="font-size:13px">Underdogs often slow it down to shorten the game. Favorites can speed it up and let talent win out.</p></div>
  <div class="panel" data-c="blue"><h3>Defense</h3>
    <p class="muted" style="font-size:13.5px">Your defenders: perimeter ${Math.round(k.pdef)} · interior ${Math.round(k.idef)} · athleticism ${Math.round(k.ath)}.</p>
    <div class="schemes">${Object.entries(DSCH).map(([key,sc])=>`<button class="scheme ${P.d===key?"on":""}" data-act="dsch" data-k="${key}" aria-pressed="${P.d===key}">
      <span class="row" style="justify-content:space-between;width:100%"><b>${sc.name}</b>${key===fd[0][0]?'<span class="tag good">Best fit</span>':""}</span>
      <small>${sc.desc}</small><small class="muted">Needs: ${sc.fitTxt}</small></button>`).join("")}</div></div>
  <div class="panel"><h3>Rebounding</h3><div class="aggr">${BOARDS.map(([n,v])=>`<button class="tab ${P.boards===v?"on":""}" data-act="boards" data-v="${v}" aria-pressed="${P.boards===v}">${n}</button>`).join("")}</div><p>${esc(BOARDS.find(b=>b[1]===P.boards)[2])}</p></div>
  <div class="panel"><h3>${seasonLabel(S.season)} team stats</h3>${gp?`<div class="statgrid">
    <div><span class="big">${f1(tt.pts/gp)}</span><span>Points per game</span></div><div><span class="big">${f1(pa/gp)}</span><span>Allowed per game</span></div>
    <div><span class="big">${pct(tt.fgm,tt.fga)}</span><span>Field goal %</span></div><div><span class="big">${pct(tt.tpm,tt.tpa)}</span><span>3-point %</span></div>
    <div><span class="big">${Math.round(tt.tpa/Math.max(1,tt.fga)*100)}%</span><span>Shots from three</span></div><div><span class="big">${f1((tt.orb+tt.drb)/gp)}</span><span>Rebounds per game</span></div>
    <div><span class="big">${f1(tt.to/gp)}</span><span>Turnovers per game</span></div><div><span class="big">${pct(tt.ftm,tt.fta)}</span><span>Free throw %</span></div></div>`:'<p class="muted">Play a game to see how your plan works.</p>'}</div>`;
}
function tabCoach(){
  return `${demeanorPanel()}${contractHTML(false)}<div class="panel" data-c="amber"><h3>Coaching skills</h3>${skillsHTML()}</div>
  <div class="panel"><h3>Facilities</h3><p class="muted" style="font-size:13.5px">Build and upgrade these in the offseason with recruiting points.</p>${facHTML(false)}</div>
  <div class="panel"><h3>Difficulty</h3><div class="aggr">${DIFF.map((x,i)=>`<button class="tab ${(S.diff??1)===i?"on":""}" data-act="diff" data-d="${i}" aria-pressed="${(S.diff??1)===i}">${x.n}</button>`).join("")}</div><p>${esc(dif().d)}</p><p class="muted" style="font-size:13px">Change it anytime. It takes effect from your next game and next offseason.</p></div>`;
}
function tabNews(){
  return `<div class="panel" data-c="amber"><h3>Program news</h3>${S.news.length?`<div class="news">${S.news.map(n=>`<div>${esc(n)}</div>`).join("")}</div>`:'<p class="muted">Nothing yet this season.</p>'}</div>${wireCard()}`;
}
function tabHistory(){
  const H=S.history||[],me=T(S.user);
  const titles=H.filter(h=>h.champ===h.team).length,bids=H.filter(h=>h.seed).length;
  const drafted=(S.alumni||[]).filter(a=>a.draft).slice(-12).reverse();
  return `<div class="statgrid"><div><span class="big">${H.length}</span><span>Seasons coached</span></div><div><span class="big">${H.reduce((s,h)=>s+h.w,0)}-${H.reduce((s,h)=>s+h.l,0)}</span><span>Career record</span></div>
    <div><span class="big">${bids}</span><span>NCAA bids</span></div><div><span class="big">${titles}</span><span>National titles</span></div></div>
  ${fanMapHTML()}${rivalryHub()}${rivalPanel()}<div class="panel"><h3>Your seasons</h3>${H.length?`<div class="tw"><table class="tbl"><thead><tr><th>Season</th><th>Team</th><th class="n">Record</th><th class="n">Conf</th><th class="n hm">NET</th><th>Postseason</th></tr></thead><tbody>${H.slice().reverse().map(h=>`<tr><td class="num">${seasonLabel(h.season)}</td><td>${badge(T(h.team))}</td><td class="n">${h.w}-${h.l}</td><td class="n">${h.cw}-${h.cl}</td><td class="n hm">${h.net}</td><td class="sub">${esc(h.result)}${h.confChamp?' <span class="tag amber">Conf tourney champ</span>':""}${h.regChamp?' <span class="tag">Reg. season champ</span>':""}</td></tr>`).join("")}</tbody></table></div>`:'<p class="muted">Finish a season to start your record book.</p>'}</div>
  ${H.length?`<div class="panel"><h3>National champions & Players of the Year</h3><div class="tw"><table class="tbl"><tbody>${H.slice().reverse().map(h=>`<tr><td class="num">${seasonLabel(h.season)}</td><td>${teamCell(h.champ)}</td><td class="sub">${h.poy?`POY: ${esc(h.poy.name)} (${esc(T(h.poy.team).abbr)})`:""}</td></tr>`).join("")}</tbody></table></div></div>`:""}
  ${drafted.length?`<div class="panel"><h3>Your players in the NBA draft</h3><div class="tw"><table class="tbl"><tbody>${drafted.map(a=>`<tr><td>${esc(a.n)} <span class="sub">${a.pos}</span></td><td class="n">${a.draft.y} · Round ${a.draft.round}, pick ${a.draft.pick}</td></tr>`).join("")}</tbody></table></div></div>`:""}
  ${Object.keys(S.rivRec||{}).length?`<div class="panel"><h3>Rivalry record</h3><div class="tw"><table class="tbl"><tbody>${Object.entries(S.rivRec).map(([k,v])=>`<tr><td>${esc(k)}</td><td class="n">${v.w}-${v.l}</td></tr>`).join("")}</tbody></table></div></div>`:""}`;
}
function boxScore(L,id){
  const t=T(id),rows=t.roster.filter(p=>L.box[p.id]&&L.box[p.id].min>0).sort((a,b)=>L.box[b.id].min-L.box[a.id].min);
  const tot={min:0,pts:0,fgm:0,fga:0,tpm:0,tpa:0,ftm:0,fta:0,orb:0,drb:0,ast:0,stl:0,blk:0,to:0};
  rows.forEach(p=>{for(const k in tot)tot[k]+=L.box[p.id][k]});
  const tr=(n,b,cls="")=>`<tr class="${cls}"><td>${n}</td><td class="n">${Math.round(b.min/60)}</td><td class="n"><b>${b.pts}</b></td><td class="n">${b.orb+b.drb}</td><td class="n">${b.ast}</td><td class="n">${b.fgm}-${b.fga}</td><td class="n">${b.tpm}-${b.tpa}</td><td class="n hm">${b.ftm}-${b.fta}</td><td class="n hm">${b.stl}</td><td class="n hm">${b.blk}</td><td class="n hm">${b.to}</td></tr>`;
  return `<div class="panel"><h3>${esc(t.name)} · ${L.score[id]}</h3><div class="tw"><table class="tbl"><thead><tr><th>Player</th><th class="n">Min</th><th class="n">Pts</th><th class="n">Reb</th><th class="n">Ast</th><th class="n">FG</th><th class="n">3PT</th><th class="n hm">FT</th><th class="n hm">Stl</th><th class="n hm">Blk</th><th class="n hm">TO</th></tr></thead><tbody>
    ${rows.map(p=>tr(`${PL[p.id]?plink(p.id,p.n):esc(p.n)} <span class="sub">${p.pos}</span>`,L.box[p.id])).join("")}${tr("<b>Team</b>",tot,"me")}</tbody></table></div></div>`;
}
function lastGameHTML(){
  const L=S.lastGame;if(!L)return "";
  const u=S.user,o=L.home===u?L.away:L.home,won=L.score[u]>L.score[o],tu=L.tstat[u],to=L.tstat[o];
  return `<div class="panel" data-c="blue"><div class="row" style="justify-content:space-between"><h3>Last game · ${esc(L.label)}</h3><span class="wl ${won?"w":"l"}" style="font-size:18px">${won?"W":"L"} ${L.score[u]}-${L.score[o]}${L.ot?` (${L.ot>1?L.ot:""}OT)`:""}</span></div>
    <p>${won?"Beat":"Lost to"} ${esc(T(o).name)}. ${esc(T(u).abbr)} shot ${pct(tu.fgm,tu.fga)}% (${tu.tpm}-${tu.tpa} from three) with ${tu.to} turnovers. ${esc(T(o).abbr)} shot ${pct(to.fgm,to.fga)}%.${L.lc?` ${L.lc} lead changes.`:""}</p>
    ${L.shots&&L.shots.length?courtSVG(L.home,L.away,L.shots,{all:true,user:u}):""}
    <details><summary>Key plays and box score</summary>
      <div class="log" style="max-height:none;margin-top:10px">${L.plays.map(t=>`<div class="hl">${esc(t)}</div>`).join("")}</div>
      <div class="grid2" style="margin-top:12px">${boxScore(L,L.away)}${boxScore(L,L.home)}</div>
    </details></div>`;
}

// ===================== THE COURT =====================
// 94 x 50 ft court at 10 units per foot. Shots are plotted where they were taken.
function courtSVG(home,away,shots,opt={}){
  const h=T(home),a=T(away),cs=courtStyle(home),L=cs.line;
  const end=x=>{const s=x<470?1:-1,r=x<470?52.5:887.5,lane=x<470?0:750,ft=x<470?190:750;
    return `<rect x="${lane}" y="190" width="190" height="120" fill="${cs.paint==="transparent"?"transparent":`color-mix(in srgb,${cs.paint} 78%,transparent)`}" stroke="${L}" stroke-width="2.5"/>
    <circle cx="${ft}" cy="250" r="60" fill="none" stroke="${L}" stroke-width="2.5"/>
    <path d="M${x<470?0:940} 33.5 H${r+s*46.8} A221.5 221.5 0 0 ${x<470?1:0} ${r+s*46.8} 466.5 H${x<470?0:940}" fill="none" stroke="${L}" stroke-width="2.5"/>
    <line x1="${r-s*12.5}" y1="220" x2="${r-s*12.5}" y2="280" stroke="#fff" stroke-width="4"/><circle cx="${r}" cy="250" r="7.5" fill="none" stroke="#ff7a1a" stroke-width="3"/>
    <path d="M${r} 210 A40 40 0 0 ${x<470?1:0} ${r} 290" fill="none" stroke="${L}" stroke-width="2"/>`};
  const list=opt.all?shots:shots.slice(-14),n=list.length;
  const dots=list.map((s,i)=>{const [x,y,m,t]=s,c=T(t).c1,mine=opt.user!=null?t===opt.user:true,op=opt.all?(mine?1:.55):(.35+.65*(i+1)/n);
    return m?`<circle cx="${x}" cy="${y}" r="${opt.all?7:9}" fill="${c}" stroke="#fff" stroke-width="2" opacity="${op.toFixed(2)}"/>`:`<g opacity="${op.toFixed(2)}" stroke="${c}" stroke-width="3.5"><line x1="${x-6}" y1="${y-6}" x2="${x+6}" y2="${y+6}"/><line x1="${x-6}" y1="${y+6}" x2="${x+6}" y2="${y-6}"/></g>`}).join("");
  const lastOne=!opt.all&&n?list[n-1]:null;
  return `<svg class="court" viewBox="0 0 940 500" role="img" aria-label="Shot chart: filled circles are makes, crosses are misses">
    <defs><pattern id="pl${cs.key}" width="940" height="22" patternUnits="userSpaceOnUse"><rect width="940" height="22" fill="${cs.wood}"/><rect y="20" width="940" height="2" fill="${cs.str}"/></pattern></defs>
    <rect width="940" height="500" fill="url(#pl${cs.key})"/>${cs.base?`<text x="235" y="488" text-anchor="middle" font-family="Chakra Petch,sans-serif" font-weight="700" font-size="20" letter-spacing="4" fill="${cs.center}" opacity=".85">${esc(cs.base)}</text><text x="705" y="26" text-anchor="middle" font-family="Chakra Petch,sans-serif" font-weight="700" font-size="20" letter-spacing="4" fill="${cs.center}" opacity=".85" transform="rotate(180 705 19)">${esc(cs.base)}</text>`:""}<rect x="2" y="2" width="936" height="496" fill="none" stroke="${L}" stroke-width="4"/>
    <line x1="470" y1="0" x2="470" y2="500" stroke="${L}" stroke-width="2.5"/><circle cx="470" cy="250" r="60" fill="color-mix(in srgb,${cs.center} 70%,transparent)" stroke="${L}" stroke-width="2.5"/>
    <text x="470" y="262" text-anchor="middle" font-family="Barlow Condensed, Arial Narrow, sans-serif" font-weight="700" font-size="${cs.logo.length>4?26:34}" fill="${cs.logoC}">${esc(cs.logo)}</text>
    ${end(0)}${end(940)}${dots}
    ${lastOne?`<circle cx="${lastOne[0]}" cy="${lastOne[1]}" r="18" fill="none" stroke="#fff" stroke-width="2.5" opacity=".8"/>`:""}
  </svg>`;
}

// ===================== LIVE GAMES =====================
let WATCH=null,wTimer=null;
const SPEED={1:1100,3:420,10:110};
function startWatch(gm,kind){
  const g=newGame(gm,true);
  sndInit();WATCH={g,gm,kind,key:gameKey(gm),speed:3,paused:false,banner:null,exp:expMargin(gm.h,gm.a,gm.neutral)};try{propStart(WATCH)}catch(e){}
  clearTimeout(wTimer);wTimer=setTimeout(wLoop,700);
}
function wStep(n){const W=WATCH,g=W.g;for(let i=0;i<n&&!g.over;i++){const bf=W.kind==="user"?{u:g.score[S.user],o:g.score[opp(g,S.user)],f:g.fouls[S.user]}:null;step(g);if(bf){rageStep(W,bf);liveStep(W,bf);studentLive(W,bf)}liveSound(W,bf);chantStep(W);wpNote(W);if(g.last&&g.last.big)W.banner=g.last.txt;try{liveFx(W,bf)}catch(e){}g.last=null;if(W.paused&&W.ht&&!W.ht.done)break}stormBanner(W);floorUpdate(W)}
function wLoop(){if(!WATCH)return;if(!WATCH.paused&&!WATCH.g.over){wStep(WATCH.speed>=10?3:1);render()}if(WATCH&&!WATCH.g.over)wTimer=setTimeout(wLoop,SPEED[WATCH.speed])}
function liveWP(W){
  const g=W.g;if(g.over)return g.score[g.home]>g.score[g.away]?1:0;
  const left=g.half<=2?((2-g.half)*1200+g.clock)/2400:g.clock/2400;
  const z=(g.score[g.home]-g.score[g.away]+W.exp*left+(g.poss===g.home?.5:-.5))/(11*Math.sqrt(Math.max(left,.0005))+.6);
  return 1/(1+Math.exp(-1.7*z));
}
function finishWatch(){
  const W=WATCH;if(!W||!W.g.over)return;WATCH=null;clearTimeout(wTimer);
  if(W.kind==="h2h"){h2hFinish(W.g);return}
  const res=finalizeGame(W.g);
  if(W.kind==="user"){playRound(res);scrollTo(0,0)}
  else{S.preRes=S.preRes||{};S.preRes[W.key]=res;news(`Game of the Day: ${T(res.hs>res.as?res.h:res.a).name} beat ${T(res.hs>res.as?res.a:res.h).name} ${Math.max(res.hs,res.as)}-${Math.min(res.hs,res.as)}.`)}
}
function renderWatch(){
  const W=WATCH,g=W.g,h=T(g.home),a=T(g.away),wp=liveWP(W);
  const clk=g.over?`FINAL${g.half>2?` (${periodName(g.half)})`:""}`:g.clock<=0?`End of ${periodName(g.half)}`:`${periodName(g.half)} · ${mmss(g.clock)}`;
  const bonus=id=>{const f=g.fouls[opp(g,id)];return f>=10?"Double bonus":f>=7?"Bonus":""};
  const side=(t,cls)=>`<div class="ws ${cls}">${badge(t)}<span class="wn">${S.ncaa&&S.ncaa.seed[t.id]!=null&&g.type==="ncaa"?`(${S.ncaa.seed[t.id]}) `:rankTag(t.id)}${esc(t.abbr)}${g.poss===t.id&&!g.over?'<i class="wpos" title="Has the ball"></i>':""}<small>Fouls ${g.fouls[t.id]}</small>${bonus(t.id)?`<small class="bonus">${bonus(t.id)}</small>`:""}</span><span class="wsc">${g.score[t.id]}</span></div>`;
  const onc=id=>`<div><b>${esc(T(id).abbr)} on the floor</b><span>${(g.lu[id]||[]).map(p=>{const b=g.box[p.id]||{pts:0};return `${p.mp?"⭐":""}${hcIcon(g,p)}${badgeIcons(p)}${esc(p.n.split(" ").pop())} ${b.pts}${(g.pf[p.id]||0)>=3?` (${g.pf[p.id]} PF)`:""}`}).join(" · ")}</span></div>`;
  const top=`
  <div class="row" style="justify-content:space-between"><span class="eyebrow">${W.kind==="gotw"?"Game of the Day · ":W.kind==="h2h"?`${esc(T(0).abbr)} vs ${esc(T(1).abbr)} · `:""}${esc(g.label)} · Live${(()=>{const tv=W.kind==="user"&&tvFor(W.gm);return tv?` · 📺 ${esc(tv.net)}`:""})()}</span><span class="muted num">${g.neutral?"Neutral site":esc(h.arena)}</span></div>
  <div class="wboard">${side(a,"away")}<div class="wmid"><span class="wclk">${clk}</span><span class="wdd">${g.run.p>=8&&!g.over?`${esc(T(g.run.t).abbr)} ${g.run.p}-0 run`:`${g.lc} lead changes`}</span></div>${side(h,"home")}</div>
  ${(()=>{const cr=crowdLevel(g),m=g.mom||0,lead=m>=0?h:a;return `<div class="momo"><span>Momentum</span><div class="mbar"><i style="left:50%;width:${Math.abs(m)*50}%;${m<0?`transform:translateX(-100%);`:""}background:${lead.c1}"></i><b></b></div><span>${Math.abs(m)<.15?"Even":esc(lead.abbr)} · Crowd: ${esc(cr.n)}${g.ssT?` · ${esc(S.ss.name)}`:""}${g.gd?" · GameDay":""}</span></div>`})()}
  ${boothHTML(W)}${noiseBar(W)}${rageBar(W)}${crowdHTML(W)}`,rest=`
  ${scorebugHTML(W)}${benchHTML(W)}${tickerHTML(W)}${propHTML(W)}${halftimeHTML(W)}
  <div class="wpbar"><span>${esc(a.abbr)} ${Math.round((1-wp)*100)}%</span><div class="wpt"><i style="width:${(1-wp)*100}%;background:${a.c1}"></i><i style="width:${wp*100}%;background:${h.c1}"></i></div><span>${Math.round(wp*100)}% ${esc(h.abbr)}</span></div>
  ${wpChart(W)}
  ${W.banner?`<div class="wbanner">${esc(W.banner)}</div>`:""}
  <div class="row">${g.over?`<button class="btn" data-act="wDone">${W.kind==="user"?"Continue":W.kind==="h2h"?"See the final":"Back to the hub"}</button>`:
    `<button class="btn ghost" data-act="wPause">${W.paused?"Resume":"Pause"}</button>${[1,3,10].map(v=>`<button class="tab ${W.speed===v?"on":""}" data-act="wSpeed" data-v="${v}">${v}x</button>`).join("")}<button class="tab" data-act="snd" aria-label="Sound">${sndOn()?"🔊":"🔇"}</button>${heatBtn(W)}<button class="btn ghost" data-act="wSkip">Skip to the end</button>${W.kind==="gotw"?'<button class="btn ghost" data-act="wLeave">Stop watching</button>':""}`}</div>
  ${g.over?"":`<div class="panel"><div class="oncourt">${onc(g.away)}${onc(g.home)}</div></div>`}
  ${liveFeedHTML(W)}<div class="panel"><h3>Play by play</h3><div class="log" style="max-height:360px">${g.log.slice(0,24).map(l=>`<div class="${l.hl?"hl":""}"><span class="t">${esc(l.t)}</span>${esc(l.txt)}</div>`).join("")}</div></div>
  ${sotnHTML(W)}${g.over?`<div class="grid2">${boxScore(g,g.away)}${boxScore(g,g.home)}</div>`:""}`;
  liveMount(W,top,rest);try{fxApply(W)}catch(e){}
  floorKick();
}
// Live games update in place: the court and its player canvas stay put, only changed sections are redrawn.
function liveMount(W,top,rest){
  const g=W.g,key=W.key+"|"+W.kind,court=()=>courtFx(W);
  if(!app.querySelector){app.innerHTML=top+`<div class="courtwrap">${court()}</div>`+rest;return}
  let root=app.querySelector(".wview");
  if(!root||root.dataset.k!==key){app.innerHTML=`<div class="wview" data-k="${esc(key)}"><div class="wv-top"></div><div class="courtwrap"><div class="wv-court"></div><canvas class="court-fl" aria-hidden="true"></canvas><div class="wv-ovl"></div></div><div class="wv-rest"></div></div>`;root=app.querySelector(".wview");W.cn=-1}
  const set=(el,h)=>{if(el._h!==h){el.innerHTML=h;el._h=h}};
  set(root.querySelector(".wv-top"),top);
  if(W.cn!==g.shots.length){W.cn=g.shots.length;root.querySelector(".wv-court").innerHTML=court()}
  set(root.querySelector(".wv-rest"),rest);
  set(root.querySelector(".wv-ovl"),overlayHTML(W));
}

function gotwGame(){
  const u=S.user,games=currentGames().filter(gm=>gm.h!==u&&gm.a!==u);if(!games.length)return null;
  const r=id=>Math.min(60,rankOf(id));
  return games.map(gm=>({gm,v:(60-r(gm.h))+(60-r(gm.a))-Math.abs(r(gm.h)-r(gm.a))*.3+(rivalryOf(gm.h,gm.a)?14:0)+(gm.type==="ncaa"?20:0)})).sort((a,b)=>b.v-a.v)[0].gm;
}
function gotwCard(){
  const gm=gotwGame();if(!gm)return "";
  const done=S.preRes&&S.preRes[gameKey(gm)],h=T(gm.h),a=T(gm.a),riv=rivalryOf(gm.h,gm.a),N=S.ncaa,sd=id=>gm.type==="ncaa"&&N&&N.seed[id]!=null?`(${N.seed[id]}) `:rankTag(id);
  return `<div class="panel" data-c="amber"><div class="row" style="justify-content:space-between"><h3>Game of the Day</h3>${riv?`<span class="tag amber">${esc(riv)}</span>`:""}</div>
    <div class="row" style="justify-content:space-between;flex-wrap:nowrap"><span class="row" style="gap:8px;flex-wrap:nowrap">${badge(a)}<b>${sd(a.id)}${esc(a.name)}</b></span><span class="muted">${gm.neutral?"vs":"at"}</span><span class="row" style="gap:8px;flex-wrap:nowrap;justify-content:flex-end;text-align:right"><b>${sd(h.id)}${esc(h.name)}</b>${badge(h)}</span></div>
    <p class="muted" style="font-size:13.5px">${esc(gm.label)} · ${esc(lineFor(gm.h,gm.a,gm.neutral))}</p>
    ${done?`<p class="num" style="font-size:18px"><b>Final: ${esc(T(done.h).abbr)} ${done.hs}, ${esc(T(done.a).abbr)} ${done.as}</b></p>`:`<div class="row"><button class="btn ghost" data-act="watchGotw">Watch it live</button></div>`}</div>`;
}

// ===================== PLAYER PAGE =====================
function findPlayer(id){if(PL[id])return {p:PL[id],t:S.teams.find(t=>t.roster.includes(PL[id])),live:true};const a=(S.alumni||[]).find(x=>x.id===id);return a?{p:a,t:null,live:false}:null}
function renderPlayer(){
  const f=findPlayer(S.pv);if(!f){S.pv=null;return renderCore()}
  const {p,t}=f,c=t||T(S.user),rows=(p.car||[]).map(r=>({y:r.y,t:r.t,s:Object.fromEntries(STATK.map((k,i)=>[k,r.s[i]]))}));
  if(f.live&&S.phase!=="offseason"&&p.s&&p.s.g)rows.push({y:S.season,t:t.id,s:p.s});
  const line=s=>{const g=Math.max(1,s.g);return `<td class="n">${s.g}</td><td class="n">${f1(s.min/60/g)}</td><td class="n"><b>${f1(s.pts/g)}</b></td><td class="n">${f1((s.orb+s.drb)/g)}</td><td class="n">${f1(s.ast/g)}</td><td class="n hm">${pct(s.fgm,s.fga)}</td><td class="n hm">${pct(s.tpm,s.tpa)}</td><td class="n hm">${pct(s.ftm,s.fta)}</td>`};
  app.innerHTML=`<div class="phead" style="background:linear-gradient(135deg,${c.c1},color-mix(in srgb,${c.c1} 40%,#000))"><span class="pno">#${p.no}</span>
    <div><div class="eyebrow" style="color:#ffd34d">${t?esc(t.name):`Former ${esc(T(S.user).name)} player`} · ${POS_NAME[p.pos]}</div><h1 style="font-size:clamp(28px,7vw,48px)">${esc(p.n)}</h1>
    ${p.rr&&p.rry?`<div class="eyebrow" style="color:#fff;opacity:.9">No. ${p.rr} overall recruit · No. ${p.prr} ${p.pos} · Class of ${p.rry}</div>`:""}<div class="num" style="font-size:16px">${p.ht?htStr(p.ht)+" · ":""}${p.hm?"From "+esc(p.hm)+" · ":""}${f.live?YRS[p.yr]+" · ":""}${p.ovr} OVR · <span class="stars">${"★".repeat(p.st||3)}</span>${p.at?` · ${esc(archName(p))}`:""}</div></div></div>
    ${(p.bd||[]).length?`<div class="panel" data-c="amber"><h3>Badges</h3><div class="row">${badgeChips(p)}</div><p class="muted" style="font-size:13px">${p.bd.map(k=>`<b>${BADGES[k][1]}</b>: ${BADGES[k][2]}.`).join(" ")}</p></div>`:""}
    ${f.live?`<div class="panel"><h3>Skills</h3><div class="attrs">${SK.map(k=>{const v=attrVal(p,k);return `<div class="attr"><span>${ATTR_NAME[k]}</span><b class="num" style="text-align:right">${v}</b><div class="bar"><i style="width:${clamp((v-35)/64*100,0,100)}%"></i></div></div>`}).join("")}</div></div>`:`<div class="panel"><p>${esc(p.left||"")}${p.draft?` · Drafted ${p.draft.y}, round ${p.draft.round}, pick ${p.draft.pick}`:""}</p></div>`}
    <div class="panel"><h3>Career stats</h3>${rows.length?`<div class="tw"><table class="tbl"><thead><tr><th>Season</th><th>Team</th><th class="n">G</th><th class="n">Min</th><th class="n">Pts</th><th class="n">Reb</th><th class="n">Ast</th><th class="n hm">FG%</th><th class="n hm">3P%</th><th class="n hm">FT%</th></tr></thead><tbody>${rows.map(r=>`<tr><td class="num">${seasonLabel(r.y)}</td><td>${badge(T(r.t))}</td>${line(r.s)}</tr>`).join("")}</tbody></table></div>`:'<p class="muted">No games yet.</p>'}</div>
    ${(p.aw||[]).length?`<div class="panel" data-c="amber"><h3>Honors</h3><div class="news">${p.aw.slice().reverse().map(x=>`<div>${esc(x)}</div>`).join("")}</div></div>`:""}
    <div class="row"><button class="btn ghost" data-act="closePlayer">← Back</button></div>`;
}

// ===================== OFFSEASON VIEW =====================
function renderOff(){
  const me=T(S.user),O=S.off,step=O.step;
  const steps=[["yearbook","Yearbook"],["recap","Season recap"],...((O.tw||[]).length?[["draft","Draft decisions"]]:[]),["jobs","Job offers"],["coach","Coach & facilities"],["portal","Transfer portal"],["recruit","Signing day"]];
  const head=`<div class="hub-head">${badge(me)}<div><div class="eyebrow">${seasonLabel(S.season)} offseason</div><h1 style="font-size:clamp(24px,5vw,36px)">${esc(steps.find(s=>s[0]===step)[1])}</h1></div></div>
    <div class="tabs">${steps.map(([k,l],i)=>`<span class="tab ${k===step?"on":""}">${i+1}. ${l}</span>`).join("")}</div>`;
  let body="";
  if(step==="yearbook"){const y=(S.yearbooks||[]).filter(x=>x.season===S.season).pop();body=`${y?ybHTML(y):'<p class="muted">No yearbook this season.</p>'}<div class="row" style="justify-content:center"><button class="btn big" data-act="offStep" data-s="recap">Next: season recap</button></div>`}
  else if(step==="recap"){
    const h=S.history[S.history.length-1];
    body=`<div class="grid2">
      <div class="panel" data-c="amber"><h3>Your season at ${esc(T(h.team).name)}</h3><p class="num" style="font-size:44px;font-weight:700;line-height:1">${h.w}-${h.l}</p><p>${esc(h.result)}. Final NET No. ${h.net}.${h.confChamp?` ${esc(CONFS[T(h.team).conf])} Tournament champions.`:""}${h.regChamp?" Regular-season champions.":""}</p><p class="muted">National champion: ${esc(T(h.champ).name)}</p></div>
      <div class="panel"><h3>Player of the Year</h3><div class="tw"><table class="tbl"><tbody>${(S.poy||[]).map((x,i)=>`<tr class="${x.team===S.user?"me":""}"><td>${i===0?"🏆 ":""}${plink(x.pid,x.name)} <span class="sub">${x.pos} · ${esc(T(x.team).abbr)}</span></td><td class="sub">${esc(x.line)}</td></tr>`).join("")}</tbody></table></div></div>
    </div>
    <div class="grid2">
      <div class="panel"><h3>Leaving the program</h3>${O.departed.length?`<div class="tw"><table class="tbl"><tbody>${O.departed.map(d=>`<tr><td class="num">${d.pos}</td><td>${esc(d.name)} <span class="sub">${d.ovr} OVR</span></td><td class="sub">${esc(d.why)}</td></tr>`).join("")}</tbody></table></div>`:'<p class="muted">Nobody left.</p>'}</div>
      <div class="panel"><h3>NBA draft</h3>${O.draft.length?`<div class="tw"><table class="tbl"><tbody>${O.draft.map(d=>`<tr class="me"><td>${esc(d.name)} <span class="sub">${d.pos}</span></td><td class="n">Round ${d.round}, pick ${d.pick}</td></tr>`).join("")}</tbody></table></div>`:'<p class="muted">None of your players were drafted.</p>'}
        <h3>Top of the draft</h3><div class="tw"><table class="tbl"><tbody>${O.topDraft.map(d=>`<tr><td class="n">${d.pick}</td><td>${esc(d.name)} <span class="sub">${d.pos} · ${esc(T(d.tid).abbr)}</span></td></tr>`).join("")}</tbody></table></div></div>
    </div>
    ${O.shot?`<div class="panel" data-c="amber"><h3>Shot of the year</h3><p>${esc(PL[O.shot.pid]?PL[O.shot.pid].n:"A former player")} (${esc(T(O.shot.tid).abbr)}) beat the buzzer to sink ${esc(T(O.shot.opp).name)} in the ${esc(O.shot.label)}.</p></div>`:""}
    <p class="muted" style="font-size:13px">Returning players improved over the summer. Check the roster after signing day.</p>
    <div class="row"><button class="btn" data-act="offStep" data-s="${(O.tw||[]).length?"draft":"jobs"}">Next: ${(O.tw||[]).length?"draft decisions":"job offers"}</button></div>`;
  } else if(step==="draft"){
    body=`${twStep(O)}<div class="row"><button class="btn" data-act="offStep" data-s="jobs">Get their decisions · next: job offers</button></div>`;
  } else if(step==="jobs"){
    body=`${jobsStep(O)}${contractHTML(true)}<div class="row"><button class="btn" data-act="offStep" data-s="coach" ${O.car.fired&&O.car.taken===undefined?"disabled":""}>Next: coach & facilities</button></div>`;
  } else if(step==="coach"){
    body=`<div class="panel" data-c="amber">${skillsHTML()}</div>
      ${tourHTML()}${posChangeHTML()}<div class="panel"><h3>Facilities</h3><p>Spend recruiting points on upgrades that help every season. <b style="color:var(--amber)">${O.points} points</b> available.</p>${facHTML(true)}</div>
      <div class="panel"><h3>Arena</h3><p>${esc(me.arena)} · ${me.cap.toLocaleString("en-US")} fans · Crowd ${crowdOf(me)}/15</p><div class="crowdbar" aria-hidden="true">${[...Array(15).keys()].map(i=>`<i class="${i<crowdOf(me)?"on":""}"></i>`).join("")}</div>
      <div class="row"><button class="btn ghost" data-act="arena" ${crowdOf(me)>=15||O.points<arenaCost(me)?"disabled":""}>${crowdOf(me)>=15?"Crowd is maxed out":`Expand the arena · ${arenaCost(me)} pts`}</button><span class="muted">+1 crowd level (of 15) and 1,500 seats. Each level is worth about 0.2 points a game at home.</span></div></div>
      <div class="row"><button class="btn" data-act="offStep" data-s="portal">Next: transfer portal</button></div>`;
  } else if(step==="portal"){
    const pres=presStars(me),posList=["All",...POS],list=O.portal.map((c,i)=>[c,i]).filter(([c])=>O.pf==="All"||c.pos===O.pf),left=PORTAL_MAX-O.portalSigned;
    body=`<div class="panel"><p>${O.portal.length} players from other programs entered the transfer portal. Sign up to ${PORTAL_MAX}. A transfer fills an open scholarship at his position, or takes the spot of your lowest-rated player there. The best transfers only want a strong program.</p>
      <p class="eyebrow num" style="font-size:18px">${O.points} points · ${left} portal spot${left===1?"":"s"} left · Your program ${starStr(pres)}</p>
      <p class="muted">Open scholarships: ${O.board.filter(b=>!b.signed).map(b=>b.pos).join(", ")||"none"}</p>
      <div class="tabs">${posList.map(k=>`<button class="tab ${O.pf===k?"on":""}" data-act="pf" data-k="${k}">${k}</button>`).join("")}</div>
      <div class="tw"><table class="tbl"><thead><tr><th>Pos</th><th>Player</th><th class="n">Yr</th><th class="n">OVR</th><th class="n"></th></tr></thead><tbody>
      ${list.map(([c,i])=>{const blocked=pres<c.minPres,cur=me.roster.filter((p,ri)=>p.pos===c.pos&&!me.openSlots.includes(ri)).map(p=>p.ovr);return `<tr><td class="num">${c.pos}</td>
        <td><span class="row" style="gap:8px;flex-wrap:nowrap">${badge(T(c.from))}<span>${esc(c.n)} <span class="stars" style="font-size:12px">${"★".repeat(c.st)}</span>${blocked?` <span class="tag bad">Wants a ${c.minPres}★ program</span>`:""}</span></span>
        <div class="sub">${esc(archName(c.p))} · ${htStr(c.p.ht)} · Last season: ${esc(c.line)} · Your ${c.pos}s: ${cur.join(", ")||"open"}</div></td>
        <td class="n">${YRS[c.yr]}</td><td class="n"><b>${c.ovr}</b></td>
        <td class="n">${c.status==="signed"?'<span class="tag good">Signed</span>':`<button class="small-btn" data-act="portal" data-i="${i}" ${blocked||O.points<c.cost||!left?"disabled":""}>Sign · ${c.cost} pts</button>`}</td></tr>`}).join("")}
      </tbody></table></div></div>
      <div class="row"><button class="btn" data-act="offStep" data-s="recruit">Next: signing day</button></div>`;
  } else {
    const open=O.board.filter(b=>!(b.signed&&b.signed.transfer)),L=classRankings(O.board.filter(b=>b.signed&&!b.signed.transfer).map(b=>({st:b.signed.st,ovr:b.signed.ovr}))),mr=L.findIndex(x=>x.tid===S.user)+1;
    body=`<div class="panel"><p>Offer scholarships to fill your open spots: high schoolers, JUCO transfers (ready to start, two years left) or international players (polished, three years left). Higher-star recruits start better, but they may pick another school. If one says no, you get half the points back. Any spot left empty goes to a 3★ walk-on. Five-stars are rare, and they lose interest when you already have blue-chippers at their position.</p>
      <p class="eyebrow num" style="font-size:18px">${O.points} recruiting points · Class rank No. ${mr}</p></div>
      <div class="panel" data-c="amber"><div class="row" style="justify-content:space-between"><h3>Live class rankings</h3><span class="tag amber">You: No. ${mr}</span></div><p class="muted" style="font-size:13.5px">Updates as you sign players. Other programs have already signed their classes.</p>${classTable(L,10)}</div>
      ${open.length?open.map(slot=>{const si=O.board.indexOf(slot);return `<div class="slot ${slot.signed?"done":""}"><div class="row" style="justify-content:space-between"><b>Open scholarship: ${POS_NAME[slot.pos]}</b>${slot.signed?`<span class="tag good">Signed ${esc(slot.signed.n)}</span>`:""}</div>
        ${slot.cands.map((c,ci)=>`<div class="cand"><span class="stars">${starStr(c.st)}</span><span>${candFace(c)}${esc(c.n)} <span class="sub">${esc(ARCH[c.pos][c.ar][0])} · ${htStr(c.ht)} · ${c.sec?"??":c.ovr} OVR</span> ${c.sec?`<span class="tag amber" title="Nobody knows how good he is">🕵️ Walk-on from ${esc(c.sec.town)}</span>`:""} ${vetTag(c)} ${famTag(c)} ${projTag(c)}${c.rg?` <span class="tag ${pipe(c.rg)?"good":""}">📍 ${esc(REGS[c.rg][0])}${pipe(c.rg)?" pipeline":""}</span>`:""}${c.rv?` <span class="tag bad" title="A rival coach is recruiting him too">vs Coach ${esc(c.rv.split(" ").pop())}</span>`:""}</span><span class="sub hide-sm">${Math.round(c.chance*100)}% interest${!c.kind&&c.status==="open"&&crowdPenalty(c.pos,c.st)>0?" · crowded at "+c.pos:""}</span>
          ${c.status==="signed"?'<span class="tag good">Signed</span>':c.status==="lost"?'<span class="tag bad">Went elsewhere</span>':`<button class="small-btn" data-act="offer" data-s="${si}" data-c="${ci}" ${slot.signed||O.points<c.cost?"disabled":""}>Offer · ${c.cost?c.cost+" pts":"free"}</button>`}</div>`).join("")}
      </div>`}).join(""):`<div class="panel"><p class="muted">No open scholarships this year.</p></div>`}
      ${(()=>{const empty=O.board.filter(b=>!b.signed).length;
        if(O.confirmFinish&&(empty||O.points>0))return `<div class="panel warn"><b>Are you sure?</b><p>${empty?`${empty} open spot${empty>1?"s":""} will go to 3★ walk-ons. `:""}${O.points>0?`${O.points} unspent recruiting points will be lost.`:""}</p>
          <div class="row"><button class="btn" data-act="finishSigning">Finish anyway</button><button class="btn ghost" data-act="cancelFinish">Keep recruiting</button></div></div>`;
        return `<div class="row"><button class="btn" data-act="finishSigning">Finish signing day and start ${seasonLabel(S.season+1)}</button>${empty?`<span class="muted">${empty} spot${empty>1?"s":""} still open</span>`:""}</div>`})()}`;
  }
  app.innerHTML=head+body;
}
function jobsStep(O){
  const me=T(S.user),C=O.car,big=C.moves.filter(m=>m.big||m.tid===S.user).slice(0,10);
  const sec=`<div class="panel ${C.fired&&C.taken===undefined?"warn":""}" data-c="blue"><h3>Your job</h3>
    <p>Expected about ${C.exp} wins, you won ${C.w}. Job security ${Math.round(C.before)} → <b>${Math.round(C.after)}</b> (${secLabel(C.after)}).</p>
    ${C.fired&&C.taken===undefined?"<p><b>You've been fired.</b> Pick your next job to keep coaching.</p>":""}${C.stay?`<p><span class="tag good">Extension</span> You turned down the offers. +10 job security and +3 recruiting points.</p>`:""}</div>`;
  let main="";
  if(C.taken!==undefined){const t=T(C.taken);main=`<div class="selfate" style="--c1:${t.c1}"><span class="eyebrow" style="color:#ffd34d">It's official</span>${logo(t)}<b>Welcome to ${esc(t.name)}</b><span>Their roster and recruiting class are already set. Your game plan comes with you.</span></div>`}
  else if(!C.stay&&C.offers.length){
    main=`<div class="panel event"><h3>${C.fired?"Schools willing to give you another shot":`${C.offers.length} school${C.offers.length>1?"s want":" wants"} you`}</h3>
    <div class="grid2">${C.offers.map(id=>{const t=T(id),f=offerInfo(id),conf=O.jobConfirm===id;return `<div class="slot">
      <div class="row"><span class="logo" style="--b1:${t.c1};--b2:${t.c2};width:52px;height:52px;font-size:15px;border-width:2px">${esc(t.abbr)}</span><div><b style="font-family:var(--display);font-weight:400;font-size:22px">${esc(t.name)}</b><br><span class="sub">${esc(CONFS[t.conf])} · <span class="stars">${starStr(presStars(t))}</span> · ${ovr(t)} OVR · ${f.yrs} yrs, $${f.sal}M a year</span></div></div>
      <p style="font-style:italic">${esc(f.pitch)}</p>
      <div class="grid2"><div>${f.go.map(x=>`<p style="font-size:13.5px;color:var(--good)">+ ${esc(x)}</p>`).join("")||'<p style="font-size:13.5px">+ A fresh start</p>'}</div><div>${f.stay.map(x=>`<p style="font-size:13.5px;color:var(--bad)">− ${esc(x)}</p>`).join("")}</div></div>
      <button class="btn ${conf?"":"ghost"}" data-act="takeJob" data-id="${id}">${conf?`Tap again to sign with ${esc(t.abbr)}`:"Take the job"}</button></div>`}).join("")}</div>
    ${C.fired?"":`<div class="row"><button class="btn" data-act="stayPut">Stay at ${esc(me.name)} and get an extension</button></div>`}</div>`;
  } else if(!C.stay)main=`<div class="panel"><h3>Quiet phone</h3><p>No schools came calling this year. Win more than people expect and bigger programs will notice.</p></div>`;
  return `${main}${sec}${realignHTML(O)}${big.length?`<div class="panel"><h3>Coaching carousel</h3><div class="news">${big.map(m=>`<div>${esc(m.txt)}</div>`).join("")}</div></div>`:""}`;
}

// ===================== ACTIONS =====================
let jumpTo=null;
function preGame(gm){runPractice();S.uniUse={k:talkKey(),u:uniForGame(gm)}}
function simUserDay(){const gm=userGame();if(gm)preGame(gm);playRound(gm?simGame(gm):null)}
function bcCallout(){return `<div class="panel event"><div class="row" style="justify-content:space-between"><h3>Bracket challenge is open</h3><span class="tag amber">Locks at tip-off</span></div><p>The First Four is done. Fill out your bracket before the first round starts.</p><div class="row"><button class="btn" data-act="tab" data-t="bracket">Fill out my bracket</button></div></div>`}
const ACT={
  resume(d){const x=(SAVED||[]).find(z=>z.n===+d.n);if(!x||!x.s)return;S=x.s;S.slot=x.n;SAVED=null;S.confirmReset=false;loadFixups();buildPL();RK.key=null},
  slotPick(d){pickSlot=+d.n;slotConfirm=null},
  slotDel(d){const n=+d.n;if(slotConfirm!==n){slotConfirm=n;return}try{localStorage.removeItem(slotKey(n))}catch(e){}const x=(SAVED||[]).find(z=>z.n===n);if(x)x.s=null;slotConfirm=null;pickSlot=n},
  menu(){if(saveT){clearTimeout(saveT);saveT=null}saveNow();S=null;SAVED=[];pickSlot=null;slotConfirm=null;saveChain.then(()=>loadSlots()).then(L=>{SAVED=L;if(!S)render()})},
  twPitch(d){twPitch(+d.id,d.k)},mm(){if(mmOpen())runMidnightMadness()},exh(d){if(exhOpen())playExhibition(d.kind,+d.k)},joinConf(){joinConf()},stayConf(){S.off.invite=null},
  pick(d){newDynasty(+d.id);scrollTo(0,0)},
  jump(d){jumpTo=d.id},
  tab(d){S.tab=d.t;tabJump=true},
  player(d){S.pv=+d.id;scrollTo(0,0)},
  closePlayer(){S.pv=null},
  osch(d){plan(S.user).o=d.k},
  dsch(d){plan(S.user).d=d.k},
  tempo(d){plan(S.user).tempo=+d.v},
  boards(d){plan(S.user).boards=+d.v},
  poll(d){S.poll=d.p},
  sim(){simUserDay()},
  simRound(){simUserDay()},
  simTo(d){const to=+d.d;while(S.phase==="regular"&&S.day<to)simUserDay()},
  simRest(){let n=0;while(S.phase==="ncaa"&&S.ncaa.champ==null&&n++<10)simUserDay()},
  selAuto(){const X=selShow();X.auto=!X.auto;if(X.auto&&X.step===0)X.step=1;selLoop()},selNext(){const X=selShow();if(X.step<SEL_LAST)X.step++;scrollTo(0,0)},selAll(){const X=selShow();X.step=SEL_LAST;X.auto=false;clearTimeout(selTimer)},
  startNcaa(){clearTimeout(selTimer);startTournament();S.tab="bracket";scrollTo(0,0)},
  demPick(d){S.coach.dem=d.k},demLook(d){S.coach.look=d.k},
  cpSel(d){S.cpSel=d.k;S.cpTgt=null;S.lastPostMsg=""},cpTgt(d){S.cpTgt=+d.id},cpost(d){coachPost(d.k,d.id===""||d.id==null?null:+d.id);S.tab="feed";tabJump=true},
  press(d){pressAnswer(d.k)},
  cFilt(d){S.cfilt=d.k},fLike(d){fLike(+d.id)},fRt(d){fRt(+d.id)},fReply(d){S.replyTo=S.replyTo===+d.id?null:+d.id},fSend(d){fSend(+d.id,d.k)},fVote(d){pollVote(+d.id,+d.o)},
  nilYes(d){nilAccept(+d.id)},nilNo(d){nilDecline(+d.id)},nilPay(d){nilPay(+d.id)},
  snd(){sndToggle()},crewNext(){const k=Object.keys(CREWS);S.crew=k[(k.indexOf(S.crew||"classic")+1)%k.length];if(WATCH)WATCH.bk=null},cSign(){contractAct("sign")},cDemand(){contractAct("demand")},cPass(){contractAct("pass")},
  mdDone(){mediaDay().done=true},mdAns(d){mdAnswer(d.k)},tour(d){takeTour(d.k)},cWood(d){court().wood=d.k},cPaint(d){court().paint=d.k},mpLegend(d){mpLegendStart(+d.id)},
  posChg(d){posChange(+d.id,d.k)},debate(d){debateRespond(d.k)},nameYes(){namingAccept()},nameBack(){namingBuyBack()},dwSign(d){dwinSign(+d.id)},hhYes(d){hhAccept(+d.id)},
  balMv(d){ballotMove(+d.id,+d.d)},balDrop(d){ballotDrop(+d.id)},balAdd(d){ballotAdd(+d.id)},balSend(){ballotSend()},
  stConf(d){S.stConf=d.k==="all"?"all":+d.k},
  offseason(){if(S.phase!=="ncaa"||!S.ncaa||S.ncaa.champ==null)return;arcSeasonEnd();mediaDayEnd();mpPreOff();beginOffseason();contractSeason();namingSeason();if(S.mp)S.off.step="mp";else secretWalkOn();scrollTo(0,0)},meltdown(){meltdown()},
  mpPos(d){MPC.pos=d.k;MPC.ar=0;MPC.ht=Math.round((HT[d.k][0]+HT[d.k][1])/2)},mpAr(d){MPC.ar=+d.k},mpHt(d){MPC.ht=+d.k},mpSt(d){MPC.st=+d.k},mpSeeOffers(){mpSeeOffers();scrollTo(0,0)},mpBack(){MPC.step="create"},
  mpCommit(d){mpStart(+d.id);scrollTo(0,0)},mpFocus(d){if(S.mp)S.mp.focus=d.k},mpReturn(){mpAutoOff();scrollTo(0,0)},mpDeclare(){mpDeclare();scrollTo(0,0)},
  mpTOffers(){const p=mpP();S.off.mpt=mpOffers(p.ovr>=82?5:p.ovr>=74?4:3,p.ovr,p.pos,S.user)},mpTBack(){S.off.mpt=null},mpTransfer(d){mpTransfer(+d.id);scrollTo(0,0)},
  mpNew(){ACT.menu();TITLE.mode="mp";MPC.step="create"},
  offStep(d){if(S.off.step==="draft"&&d.s!=="draft")twResolve();if(d.s!=="jobs"&&d.s!=="draft"&&S.off.car.fired&&S.off.car.taken===undefined)return;S.off.step=d.s;scrollTo(0,0)},
  takeJob(d){const O=S.off,id=+d.id;if(O.jobConfirm!==id){O.jobConfirm=id;return}takeJob(id);scrollTo(0,0)},
  stayPut(){const C=S.off.car;if(C.stay||C.fired||C.taken!==undefined)return;C.stay=true;S.job.sec=clamp(S.job.sec+10,0,100);C.after=S.job.sec;S.off.points+=3;news("You turned down the offers. The AD rewarded you with an extension.")},
  skill(d){if(S.coach.pts>0&&S.coach[d.k]<3){S.coach.pts--;S.coach[d.k]++}},
  fac(d){const l=fac(d.k),c=FAC_COST[l];if(l<3&&S.off&&S.off.points>=c){S.off.points-=c;S.fac=S.fac||{};S.fac[d.k]=l+1;news(`${FAC[d.k][0]} upgraded to level ${l+1}.`)}},
  arena(){expandArena()},
  portal(d){portalSign(+d.i)},
  pf(d){S.off.pf=d.k},
  offer(d){offer(+d.s,+d.c)},
  finishSigning(){const O=S.off;if(!O)return;if(!O.confirmFinish&&(O.board.some(b=>!b.signed)||O.points>0)){O.confirmFinish=true;return}finishSigning();scrollTo(0,0)},
  cancelFinish(){S.off.confirmFinish=false},
  diff(d){S.diff=+d.d},
  editName(d){S.editing=+d.id},
  cancelName(){S.editing=null},
  saveName(d){const el=document.getElementById("nm-"+d.id),v=el?el.value.replace(/\s+/g," ").trim().slice(0,28):"";if(v&&PL[d.id])PL[d.id].n=v;S.editing=null},
  depth(d){const me=T(S.user),p=PL[+d.id];if(!p)return;const list=depthOf(me,p.pos).map(x=>x.id),i=list.indexOf(p.id),j=i+(+d.d);if(j<0||j>=list.length)return;[list[i],list[j]]=[list[j],list[i]];me.depth=me.depth||{};me.depth[p.pos]=list},
  depthAuto(){T(S.user).depth={}},
  trash(d){trashChoose(d.c)},
  watch(){const gm=userGame();if(gm){preGame(gm);startWatch(gm,"user");scrollTo(0,0)}},
  magRead(){S.magIntro=null;S.tab="preseason";scrollTo(0,0)},magDone(){S.magIntro=null;S.tab="home";scrollTo(0,0)},lockSched(){S.schedLocked=true;scrollTo(0,0)},
  autoSched(d){autoSchedule(d.m)},homeAway(d){toggleHome(+d.w)},event(d){setEvent(+d.k)},
  talk(d){const p=PL[+d.id];if(!p||talksLeft()<1||S.phase==="offseason"||!T(S.user).roster.includes(p))return;S.talk.left--;doTalk(p,d.k)},
  pracInt(d){const P=prac();if(P.done===talkKey())return;P.int=d.k;P.drills=P.drills.slice(0,INTENSITY[d.k].max)},
  pracDrill(d){const P=prac();if(P.done===talkKey())return;const i=P.drills.indexOf(d.k);if(i>=0)P.drills.splice(i,1);else if(P.drills.length<INTENSITY[P.int].max)P.drills.push(d.k)},
  uniEdit(d){uni().edit=d.k},uniPick(d){uni().pick=d.k},uniColor(d){const U=uni(),x=U.sets.find(z=>z.k===U.edit);if(x&&/^#[0-9a-f]{6}$/i.test(d.v))x[d.p]=d.v},
  uniReset(){const U=uni(),x=U.sets.find(z=>z.k===U.edit),def=uniDefaults(T(S.user)).find(z=>z.k===U.edit);if(x&&def)Object.assign(x,def)},
  bcView(d){bc().view=+d.r},bcPick(d){if(bcOpen())bcPick(+d.r,+d.i,+d.id)},bcChalk(){if(bcOpen())bcFillChalk()},bcReset(){if(bcOpen()){const B=bc();B.picks=[[],[],[],[],[],[]];B.view=1}},
  ybOpen(d){S.ybView=+d.s;scrollTo(0,0)},ybClose(){S.ybView=null;S.tab="trophies";scrollTo(0,0)},
  watchGotw(){const gm=gotwGame();if(gm){startWatch(gm,"gotw");scrollTo(0,0)}},
  wPause(){if(WATCH)WATCH.paused=!WATCH.paused},
  themeNight(d){setTheme(d.k)},ssTrad(d){const X=ss(),i=X.trad.indexOf(d.k);if(i>=0)X.trad.splice(i,1);else if(X.trad.length<SS_MAX)X.trad.push(d.k)},
  wSpeed(d){if(WATCH)WATCH.speed=+d.v},
  wSkip(){if(WATCH){let n=0;while(!WATCH.g.over&&n++<3000)wStep(1)}},
  wLeave(){WATCH=null;DCC=null;clearTimeout(wTimer)},
  wDone(){finishWatch()},
  reset(){ACT.menu()},
  titleMode(d){TITLE.mode=d.m;if(d.m!=="h2h")H2H.result=null;scrollTo(0,0)},h2hTab(d){H2H.tab=d.k;H2H.err=""},
  h2hSrc(d){if(d.w==="me")H2H.mySrc=d.v;else H2H.src=d.v},h2hSlot(d){if(d.w==="me")H2H.mySlot=+d.n;else H2H.slot=+d.n},h2hSite(d){H2H.site=d.v},
  h2hCreate(){h2hCreate()},h2hNew(){H2H.code=""},h2hLoad(d){h2hLoad(d.want)},h2hClear(){H2H.incoming=null},h2hPlay(d){h2hPlay(d.live==="1")},
  h2hRematch(){H2H.result=null;H2H.code="";H2H.tab="create";scrollTo(0,0)},h2hDone(){H2H.result=null;H2H.code="";H2H.tab="create";scrollTo(0,0)},
};
const HEAVY=new Set(["sim","simRound","simTo","simRest","offseason","finishSigning","pick","wDone"]);
let busy=false;
document.addEventListener("click",e=>{
  const b=e.target.closest("[data-act]");if(!b||b.disabled||busy)return;
  const act=b.dataset.act,data={...b.dataset};
  if(act==="h2hCopy"){copyCode(data.from);return}
  if(S&&act!=="reset")S.confirmReset=false;
  if(HEAVY.has(act)){busy=true;const ov=document.getElementById("busy");ov.hidden=false;setTimeout(()=>{try{runAct(act,data)}finally{busy=false;ov.hidden=true}},40);return}
  runAct(act,data);
});
function runAct(act,data){
  ACT[act](data);
  if(S&&!WATCH)save();
  render();
  if(jumpTo){const el=document.getElementById(jumpTo);jumpTo=null;if(el)el.scrollIntoView({behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth",block:"start"})}
  if(S&&S.editing){const el=document.getElementById("nm-"+S.editing);if(el){el.focus();el.select()}}
  if(S)showToasts();
}
document.addEventListener("input",e=>{if(e.target.id==="h2hCoach"){const d=h2hStore();d.coach=e.target.value.trim().slice(0,20);h2hSave(d)}if(e.target.id==="coachName"&&S){S.coach.name=e.target.value.trim().slice(0,22);save()}if(e.target.id==="mpName")MPC.name=e.target.value.slice(0,24);if(e.target.id==="ssName"&&S){ss().name=e.target.value.trim().slice(0,28)||ss().name;save()}});
document.addEventListener("toggle",e=>{if(S&&e.target.classList&&e.target.classList.contains("gd-more"))S.gdOpen=e.target.open},true);
document.addEventListener("change",e=>{
  const id=e.target.id||"";
  if(S&&(id==="cLogo"||id==="cBase")){const C=court();if(id==="cLogo")C.logo=e.target.value.trim().slice(0,6)||T(S.user).abbr;else C.base=e.target.value.trim().slice(0,22);render();return}
  if(id.startsWith("h2hProg-")){const v=e.target.value===""?null:+e.target.value;if(id.endsWith("me"))H2H.myProg=v;else H2H.prog=v;return}
  if(!S)return;
  if(id.startsWith("uc-")){ACT.uniColor({p:id.slice(3),v:e.target.value});save();render();return}
  if(id.startsWith("sw-")&&canEditSched()){doSwap(+id.slice(3),+e.target.value);save();render()}
});
document.addEventListener("keydown",e=>{
  const el=e.target;if(!el.id||!el.id.startsWith("nm-"))return;
  if(e.key==="Enter"){e.preventDefault();ACT.saveName({id:el.id.slice(3)});save();render()}
  else if(e.key==="Escape"){S.editing=null;render()}
});

// ===================== BOOT =====================
Object.assign(ACT,ACT17);patchACT18();
window.claude?.hot?.snapshot?.(()=>({S}));
// One-time repair for saves from before the development fix: a practice drill let your players climb to 99.
// Ratings above 84 on teams you've coached are pulled back toward realistic levels; everyone keeps their rank order.
function fixInflation(){
  if(!S||S.fix99)return;S.fix99=true;
  const ids=new Set([S.user,S.firstTeam,...(S.history||[]).map(h=>h.team)].filter(x=>x!=null));let n=0,top=0;
  for(const id of ids){const t=S.teams[id];if(!t)continue;for(const p of t.roster)if(p.ovr>84){top=Math.max(top,p.ovr);p.ovr=Math.round(84+(p.ovr-84)*.45);n++}}
  if(S.prac)S.prac.dev=Math.min(1.5,S.prac.dev||0);
  if(n)news(`Ratings repair: ${n} of your players were brought back to realistic levels (your best was ${top} OVR before). Development now slows near the top of the scale.`);
  try{save()}catch(e){}
}
function loadFixups(){if(S.retired&&!Array.isArray(S.retired)){S.coachEnd=S.retired;S.retired=null}fixInflation();crowdInit();if(S.phase!=="offseason"&&!S.emAdded){addEmmett();S.emAdded=true}if(!S.bdInit){earnBadges(true);S.bdInit=true}}
function start(data){
  S=(data&&data.S)||null;if(S){loadFixups();buildPL();RK.key=null}
  render();
  if(!S)loadSlots().then(L=>{SAVED=L;if(!S)render()});
}
window.claude?.hot?.ready?window.claude.hot.ready(start):start(window.claude?.hot?.data??{});
