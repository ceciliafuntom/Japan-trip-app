// Gợi ý chọn tay. Muốn thêm/bớt thì sửa file này.
// Mỗi quán/điểm: [tên, khu vực, ghi chú]. Shopping xếp sẵn: to và nổi tiếng đứng trước.
const AREAS = { // toạ độ gần đúng của khu vực, dùng để tính "gần chỗ tao đi"
  Shibuya:[35.659,139.700], Shinjuku:[35.690,139.700], Ginza:[35.672,139.765], Harajuku:[35.670,139.705], Asakusa:[35.712,139.796],
  Akihabara:[35.699,139.773], Ueno:[35.712,139.776], Ikebukuro:[35.730,139.718], Odaiba:[35.625,139.775], 'Tokyo Station':[35.681,139.767],
  Tsukiji:[35.665,139.770], Roppongi:[35.660,139.731], Oshiage:[35.710,139.813], Machida:[35.512,139.471],
  Gion:[35.003,135.775], Kawaramachi:[35.004,135.769], 'Kyoto Station':[34.986,135.758], Arashiyama:[35.009,135.667], Higashiyama:[34.995,135.785], Fushimi:[34.967,135.773],
  Umeda:[34.705,135.498], Namba:[34.666,135.501], Shinsaibashi:[34.675,135.501], Tennoji:[34.646,135.514], 'Rinku Town':[34.407,135.300],
  Nara:[34.684,135.828], Yokohama:[35.454,139.638], Hakone:[35.233,139.107], Gotemba:[35.308,138.966], Kawaguchiko:[35.498,138.769],
  Hiroshima:[34.394,132.459], Miyajima:[34.296,132.320], Hakata:[33.590,130.420], Tenjin:[33.591,130.399],
  Sapporo:[43.062,141.354], Susukino:[43.055,141.353], Sakae:[35.169,136.908], 'Nagoya Station':[35.171,136.882], Sannomiya:[34.694,135.196],
};

const CITIES = {
  Tokyo: { at:[35.681,139.767], food: [
    ['Ichiran Shibuya','Shibuya','ramen tonkotsu'], ['Fuunji','Shinjuku','tsukemen ramen'], ['Afuri Harajuku','Harajuku','ramen yuzu'],
    ['Sushi Dai','Tsukiji','sushi, ở chợ Toyosu'], ['Uobei Shibuya Dogenzaka','Shibuya','sushi băng chuyền'], ['Gyukatsu Motomura','Shibuya','gyukatsu bò chiên xù'],
    ['Maisen Aoyama','Harajuku','tonkatsu'], ['Tempura Tendon Tenya Asakusa','Asakusa','tempura tendon'], ['Asakusa Imahan','Asakusa','wagyu sukiyaki'],
    ['Omoide Yokocho','Shinjuku','yakitori, izakaya'], ['Tsukiji Outer Market','Tsukiji','hải sản, trứng cuộn'],
  ], see: [
    ['Senso-ji','Asakusa','chùa cổ'], ['Shibuya Sky','Shibuya','ngắm toàn cảnh'], ['Meiji Jingu','Harajuku','đền giữa rừng'], ['Tokyo Skytree','Oshiage','tháp'],
    ['teamLab Planets','Odaiba','triển lãm ánh sáng'], ['Ueno Park','Ueno','công viên, bảo tàng'],
  ], shop: [
    ['Shibuya Parco','Shibuya','Nintendo, Pokémon, thời trang'], ['Mega Don Quijote Shibuya','Shibuya','mua đủ thứ, miễn thuế'], ['Isetan Shinjuku','Shinjuku','bách hoá lớn, mỹ phẩm'],
    ['Lumine Est Shinjuku','Shinjuku','thời trang trẻ'], ['Ginza Six','Ginza','cao cấp'], ['Uniqlo Ginza','Ginza','Uniqlo flagship'], ['Takeshita Street','Harajuku','phố đồ trẻ'],
    ['Sunshine City','Ikebukuro','TTTM, Pokémon Center'], ['Yodobashi Camera Akiba','Akihabara','điện tử'], ['Radio Kaikan','Akihabara','figure, anime'],
    ['Tokyo Character Street','Tokyo Station','đồ nhân vật'], ['DiverCity Tokyo Plaza','Odaiba','TTTM, tượng Gundam'], ['Ameyoko','Ueno','chợ, giá rẻ'], ['Nakamise Shopping Street','Asakusa','quà lưu niệm'],
    ['Grandberry Park','Machida','outlet'],
  ]},
  Kyoto: { at:[35.011,135.768], food: [
    ['Ichiran Kyoto Kawaramachi','Kawaramachi','ramen tonkotsu'], ['Honke Daiichi Asahi','Kyoto Station','ramen shoyu'], ['Musashi Sushi Sanjo','Kawaramachi','sushi băng chuyền'],
    ['Katsukura Sanjo','Kawaramachi','tonkatsu'], ['Nishiki Market','Kawaramachi','ăn vặt, hải sản'], ['Nakamura Tokichi Kyoto Station','Kyoto Station','matcha'], ['Arashiyama Yoshimura','Arashiyama','soba'],
  ], see: [
    ['Fushimi Inari Taisha','Fushimi','ngàn cổng torii'], ['Kiyomizu-dera','Higashiyama','chùa trên đồi'], ['Arashiyama Bamboo Grove','Arashiyama','rừng tre'],
    ['Kinkaku-ji','Kyoto','chùa vàng'], ['Gion Hanamikoji','Gion','phố cổ'],
  ], shop: [
    ['Kyoto Porta','Kyoto Station','TTTM ga Kyoto'], ['Kyoto Takashimaya','Kawaramachi','bách hoá lớn'], ['Teramachi Shopping Street','Kawaramachi','phố mái vòm'],
    ['Shinkyogoku Shopping Street','Kawaramachi','quà lưu niệm'], ['Aeon Mall Kyoto','Kyoto Station','TTTM'], ['Ninenzaka Sannenzaka','Higashiyama','đồ thủ công'],
  ]},
  Osaka: { at:[34.694,135.502], food: [
    ['Ichiran Dotonbori','Namba','ramen tonkotsu'], ['Kinryu Ramen Dotonbori','Namba','ramen'], ['Takoyaki Wanaka Sennichimae','Namba','takoyaki'],
    ['Mizuno Dotonbori','Namba','okonomiyaki'], ['Kushikatsu Daruma Shinsekai','Tennoji','kushikatsu đồ xiên'], ['Rikuro Cheesecake Namba','Namba','bánh phô mai'], ['Kuromon Ichiba Market','Namba','hải sản, wagyu'],
  ], see: [
    ['Dotonbori','Namba','phố ăn chơi'], ['Osaka Castle','Osaka','lâu đài'], ['Universal Studios Japan','Osaka','công viên giải trí'], ['Umeda Sky Building','Umeda','ngắm cảnh'], ['Tsutenkaku','Tennoji','tháp'],
  ], shop: [
    ['Shinsaibashi-suji','Shinsaibashi','phố mua sắm chính'], ['Grand Front Osaka','Umeda','TTTM lớn'], ['Daimaru Shinsaibashi','Shinsaibashi','bách hoá'], ['Hankyu Umeda Main Store','Umeda','bách hoá lớn'],
    ['Don Quijote Dotonbori','Namba','mua đủ thứ'], ['Namba Parks','Namba','TTTM'], ['Abeno Harukas Kintetsu','Tennoji','bách hoá cao tầng'], ['Rinku Premium Outlets','Rinku Town','outlet gần sân bay KIX'],
  ]},
  Nara: { at:[34.685,135.805], food: [['Nakatanidou','Nara','mochi'], ['Kamaiki Nara','Nara','udon']],
    see: [['Nara Park','Nara','hươu'], ['Todai-ji','Nara','đại Phật'], ['Kasuga Taisha','Nara','đền đèn lồng']],
    shop: [['Higashimuki Shopping Street','Nara','phố mua sắm gần ga'], ['Mochiidono Shopping Street','Nara','đồ thủ công']] },
  Yokohama: { at:[35.444,139.638], food: [['Yoshimuraya','Yokohama','ramen iekei'], ['Yokohama Chinatown','Yokohama','dimsum, bánh bao']],
    see: [['Cup Noodles Museum','Yokohama','tự làm mì ly'], ['Minato Mirai 21','Yokohama','bến cảng']],
    shop: [['Yokohama Red Brick Warehouse','Yokohama','quà, đồ thủ công'], ['Landmark Plaza','Yokohama','TTTM'], ['Mitsui Outlet Park Yokohama Bayside','Yokohama','outlet']] },
  Hakone: { at:[35.233,139.107], food: [['Hatsuhana Soba Honten','Hakone','soba']],
    see: [['Owakudani','Hakone','thung lũng núi lửa'], ['Hakone Shrine','Hakone','torii trên hồ'], ['Hakone Open-Air Museum','Hakone','bảo tàng ngoài trời']],
    shop: [['Gotemba Premium Outlets','Gotemba','outlet rất lớn, nhìn ra Fuji'], ['Hakone-Yumoto Shopping Street','Hakone','đặc sản']] },
  'Kawaguchiko (Fuji)': { at:[35.500,138.765], food: [['Houtou Fudou','Kawaguchiko','mì houtou']],
    see: [['Chureito Pagoda','Kawaguchiko','chụp Fuji'], ['Oishi Park','Kawaguchiko','hoa và hồ']],
    shop: [['Gotemba Premium Outlets','Gotemba','outlet rất lớn'], ['Kawaguchiko Station','Kawaguchiko','quà Fuji']] },
  Hiroshima: { at:[34.394,132.459], food: [['Okonomimura','Hiroshima','okonomiyaki'], ['Kakiya Miyajima','Miyajima','hàu nướng']],
    see: [['Hiroshima Peace Memorial Park','Hiroshima','công viên hoà bình'], ['Itsukushima Shrine','Miyajima','torii trên biển']],
    shop: [['Hondori Shopping Street','Hiroshima','phố chính'], ['Hiroshima Parco','Hiroshima','thời trang']] },
  Fukuoka: { at:[33.590,130.401], food: [['Ichiran Honten Nakasu','Tenjin','ramen tonkotsu'], ['Hakata Issou','Hakata','ramen'], ['Motsunabe Ooyama Hakata','Hakata','lẩu lòng']],
    see: [['Dazaifu Tenmangu','Fukuoka','đền học hành'], ['Ohori Park','Fukuoka','công viên hồ']],
    shop: [['Canal City Hakata','Hakata','TTTM lớn'], ['JR Hakata City','Hakata','ga + TTTM'], ['Tenjin Underground Mall','Tenjin','phố ngầm']] },
  Sapporo: { at:[43.062,141.354], food: [['Ganso Sapporo Ramen Yokocho','Susukino','ramen miso'], ['Daruma Jingisukan','Susukino','thịt cừu nướng'], ['Nijo Market','Sapporo','hải sản']],
    see: [['Odori Park','Sapporo','công viên, lễ hội tuyết'], ['Shiroi Koibito Park','Sapporo','xưởng bánh']],
    shop: [['Sapporo Stellar Place','Sapporo','TTTM ga'], ['Tanukikoji Shopping Street','Susukino','phố mái vòm'], ['Mitsui Outlet Park Sapporo Kitahiroshima','Sapporo','outlet']] },
  Nagoya: { at:[35.171,136.882], food: [['Atsuta Horaiken','Sakae','hitsumabushi lươn'], ['Yabaton Yabacho','Sakae','miso katsu']],
    see: [['Nagoya Castle','Nagoya','lâu đài'], ['Ghibli Park','Nagoya','cần đặt vé trước']],
    shop: [['JR Nagoya Takashimaya','Nagoya Station','bách hoá lớn'], ['Osu Shopping Street','Sakae','phố đồ cũ, anime'], ['Oasis 21','Sakae','TTTM']] },
  Kobe: { at:[34.694,135.196], food: [['Steak Aoyama','Sannomiya','bò Kobe'], ['Mouriya Honten','Sannomiya','bò Kobe']],
    see: [['Kobe Harborland','Kobe','bến cảng'], ['Kitano Ijinkan','Kobe','phố nhà Tây']],
    shop: [['Sannomiya Center Gai','Sannomiya','phố mua sắm'], ['Kobe Harborland umie','Kobe','TTTM'], ['Kobe-Sanda Premium Outlets','Kobe','outlet']] },
};

// Chỉ có nút tìm trên Google Maps cho mấy nơi này (chưa có danh sách chọn tay).
const OTHER_CITIES = { Nikko:[36.720,139.699], Kamakura:[35.319,139.550], Kanazawa:[36.561,136.656], 'Naha (Okinawa)':[26.212,127.681] };
